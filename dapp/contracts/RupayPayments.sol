// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Rupay merchant payments
/// @notice On-chain version of the Rupay journey: a shop creates a payment request (shown as a QR code), the
///         customer pays it once with the tPKR test token, and the shop sees PAID when the chain confirms it.
///         Refunds are linked to the original payment. Compliance can freeze an address. The admin can pause
///         all payments (the circuit breaker). Customers can also send tokens to anyone with a memo.
/// @dev The contract is the system of record: every state change emits an event, so any screen can rebuild
///      the full history (and reconcile it) from the chain alone.
contract RupayPayments is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant COMPLIANCE_ROLE = keccak256("COMPLIANCE_ROLE");

    /// @notice Highest fee the admin may set: 2% (200 basis points).
    uint16 public constant MAX_FEE_BPS = 200;

    enum Status { None, Open, Paid, Refunded, Cancelled }

    struct Merchant {
        string name;
        bool active;
        uint64 registeredAt;
    }

    struct PaymentRequest {
        address merchant;
        uint64 createdAt;
        uint64 expiresAt;
        Status status;
        address payer;
        uint64 paidAt;
        uint256 amount;
        uint256 fee;
        string orderRef;
    }

    IERC20 public immutable token;
    /// @notice Block the contract was deployed in: screens start reading its event history from here.
    uint256 public immutable deployBlock;
    address public treasury;
    uint16 public feeBps;
    /// @notice Largest single payment or transfer (a simple limit, like a wallet tier limit).
    uint256 public maxPaymentAmount;

    uint256 public nextRequestId = 1;
    mapping(uint256 => PaymentRequest) private _requests;
    mapping(address => Merchant) public merchants;
    mapping(address => bool) public frozen;

    event MerchantRegistered(address indexed merchant, string name);
    event MerchantStatusChanged(address indexed merchant, bool active);
    event PaymentRequestCreated(uint256 indexed id, address indexed merchant, uint256 amount, string orderRef, uint64 expiresAt);
    event PaymentRequestCancelled(uint256 indexed id, address indexed merchant);
    event PaymentSettled(uint256 indexed id, address indexed payer, address indexed merchant, uint256 amount, uint256 fee);
    event PaymentRefunded(uint256 indexed id, address indexed payer, address indexed merchant, uint256 amount, string reason);
    event MoneySent(address indexed from, address indexed to, uint256 amount, string memo);
    event AddressFrozen(address indexed account, bool frozen, string reason);
    event FeeChanged(uint16 feeBps, address treasury);
    event LimitChanged(uint256 maxPaymentAmount);

    error NotActiveMerchant(address account);
    error AccountFrozen(address account);
    error InvalidAmount();
    error AboveLimit(uint256 amount, uint256 limit);
    error RequestNotOpen(uint256 id, Status status);
    error RequestExpired(uint256 id);
    error NotRequestMerchant(uint256 id);
    error CannotPaySelf();
    error FeeTooHigh(uint16 feeBps);
    error ZeroAddress();

    constructor(IERC20 token_, address admin, address treasury_, uint16 feeBps_, uint256 maxPaymentAmount_) {
        if (address(token_) == address(0) || admin == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        token = token_;
        deployBlock = block.number;
        treasury = treasury_;
        feeBps = feeBps_;
        maxPaymentAmount = maxPaymentAmount_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(COMPLIANCE_ROLE, admin);
    }

    // ------------------------------------------------------------------ merchants (admin)

    function registerMerchant(address merchant, string calldata name) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (merchant == address(0)) revert ZeroAddress();
        merchants[merchant] = Merchant({name: name, active: true, registeredAt: uint64(block.timestamp)});
        emit MerchantRegistered(merchant, name);
    }

    function setMerchantActive(address merchant, bool active) external onlyRole(DEFAULT_ADMIN_ROLE) {
        merchants[merchant].active = active;
        emit MerchantStatusChanged(merchant, active);
    }

    // ------------------------------------------------------------------ payment requests (merchant)

    /// @notice A shop creates a request for an exact amount. The id goes into the QR code.
    function createPaymentRequest(uint256 amount, string calldata orderRef, uint64 ttlSeconds)
        external
        whenNotPaused
        returns (uint256 id)
    {
        if (!merchants[msg.sender].active) revert NotActiveMerchant(msg.sender);
        if (frozen[msg.sender]) revert AccountFrozen(msg.sender);
        if (amount == 0) revert InvalidAmount();
        if (amount > maxPaymentAmount) revert AboveLimit(amount, maxPaymentAmount);
        id = nextRequestId++;
        uint64 expiresAt = uint64(block.timestamp) + (ttlSeconds == 0 ? 15 minutes : ttlSeconds);
        PaymentRequest storage r = _requests[id];
        r.merchant = msg.sender;
        r.createdAt = uint64(block.timestamp);
        r.expiresAt = expiresAt;
        r.status = Status.Open;
        r.amount = amount;
        r.orderRef = orderRef;
        emit PaymentRequestCreated(id, msg.sender, amount, orderRef, expiresAt);
    }

    function cancelPaymentRequest(uint256 id) external {
        PaymentRequest storage r = _requests[id];
        if (r.merchant != msg.sender) revert NotRequestMerchant(id);
        if (r.status != Status.Open) revert RequestNotOpen(id, r.status);
        r.status = Status.Cancelled;
        emit PaymentRequestCancelled(id, msg.sender);
    }

    // ------------------------------------------------------------------ paying (customer)

    /// @notice Pay a request. It can be paid exactly once: a second attempt reverts (business idempotency).
    /// @dev The customer first approves this contract to spend `amount` tPKR. The shop receives the amount minus
    ///      the fee; the treasury receives the fee. State is updated before tokens move (checks-effects-interactions).
    function pay(uint256 id) external whenNotPaused nonReentrant {
        PaymentRequest storage r = _requests[id];
        if (r.status != Status.Open) revert RequestNotOpen(id, r.status);
        if (block.timestamp > r.expiresAt) revert RequestExpired(id);
        if (frozen[msg.sender]) revert AccountFrozen(msg.sender);
        if (frozen[r.merchant]) revert AccountFrozen(r.merchant);
        if (!merchants[r.merchant].active) revert NotActiveMerchant(r.merchant);
        if (msg.sender == r.merchant) revert CannotPaySelf();

        uint256 fee = (r.amount * feeBps) / 10_000;
        r.status = Status.Paid;
        r.payer = msg.sender;
        r.paidAt = uint64(block.timestamp);
        r.fee = fee;

        token.safeTransferFrom(msg.sender, r.merchant, r.amount - fee);
        if (fee > 0) token.safeTransferFrom(msg.sender, treasury, fee);
        emit PaymentSettled(id, msg.sender, r.merchant, r.amount, fee);
    }

    /// @notice The shop refunds a paid request to the customer, linked to the original by its id.
    /// @dev The shop returns what it received (amount minus fee). The shop approves this contract first.
    function refund(uint256 id, string calldata reason) external whenNotPaused nonReentrant {
        PaymentRequest storage r = _requests[id];
        if (r.merchant != msg.sender) revert NotRequestMerchant(id);
        if (r.status != Status.Paid) revert RequestNotOpen(id, r.status);
        r.status = Status.Refunded;
        uint256 back = r.amount - r.fee;
        token.safeTransferFrom(msg.sender, r.payer, back);
        emit PaymentRefunded(id, r.payer, msg.sender, back, reason);
    }

    // ------------------------------------------------------------------ send money (customer to anyone)

    /// @notice Send tPKR to any address with a memo, under the same freeze, limit and pause controls.
    function sendMoney(address to, uint256 amount, string calldata memo) external whenNotPaused nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (amount > maxPaymentAmount) revert AboveLimit(amount, maxPaymentAmount);
        if (frozen[msg.sender]) revert AccountFrozen(msg.sender);
        if (frozen[to]) revert AccountFrozen(to);
        if (to == msg.sender) revert CannotPaySelf();
        token.safeTransferFrom(msg.sender, to, amount);
        emit MoneySent(msg.sender, to, amount, memo);
    }

    // ------------------------------------------------------------------ controls

    /// @notice Compliance freezes or unfreezes an address (for example a watch-list match), with a reason.
    function setFrozen(address account, bool isFrozen, string calldata reason) external onlyRole(COMPLIANCE_ROLE) {
        frozen[account] = isFrozen;
        emit AddressFrozen(account, isFrozen, reason);
    }

    /// @notice Circuit breaker: stop all payments, refunds and transfers.
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function setFee(uint16 feeBps_, address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        if (treasury_ == address(0)) revert ZeroAddress();
        feeBps = feeBps_;
        treasury = treasury_;
        emit FeeChanged(feeBps_, treasury_);
    }

    function setMaxPaymentAmount(uint256 limit) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxPaymentAmount = limit;
        emit LimitChanged(limit);
    }

    // ------------------------------------------------------------------ views

    function getPaymentRequest(uint256 id) external view returns (PaymentRequest memory) {
        return _requests[id];
    }
}
