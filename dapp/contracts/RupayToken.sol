// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title Rupay test rupee (tPKR)
/// @notice A WORTHLESS test token for the Rupay DApp. It is not money, has no value, cannot be bought or
///         redeemed, and exists only on a local or test network. Anyone can claim test tokens from the faucet.
/// @dev Two decimals, so 1 tPKR = 100 units, the same as rupees and paisa in the Rupay EIS ledger.
contract RupayToken is ERC20, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @notice Test tokens handed out per faucet claim (10,000.00 tPKR).
    uint256 public constant FAUCET_AMOUNT = 10_000_00;
    /// @notice How long an address waits between faucet claims.
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    mapping(address => uint256) public lastFaucetClaim;

    event FaucetClaimed(address indexed to, uint256 amount);

    error FaucetCoolingDown(uint256 availableAt);

    constructor(address admin) ERC20("Rupay Test Rupee", "tPKR") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, admin);
    }

    function decimals() public pure override returns (uint8) {
        return 2;
    }

    /// @notice Claim free test tokens, once per day per address.
    function faucet() external {
        uint256 last = lastFaucetClaim[msg.sender];
        if (last != 0 && block.timestamp < last + FAUCET_COOLDOWN) {
            revert FaucetCoolingDown(last + FAUCET_COOLDOWN);
        }
        lastFaucetClaim[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
        emit FaucetClaimed(msg.sender, FAUCET_AMOUNT);
    }

    /// @notice The admin can mint test tokens (used by the demo seed script).
    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}
