// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint16, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title VeilOdds - Encrypted dice guessing game
/// @notice Players buy encrypted points with ETH, start a round, guess BIG/SMALL, and earn encrypted rewards.
contract VeilOdds is ZamaEthereumConfig {
    uint64 public constant POINTS_PER_ETH = 100_000;
    uint64 public constant WAGER_COST = 1_000;
    uint64 public constant WIN_REWARD = 10_000;

    struct Round {
        euint8 dieA;
        euint8 dieB;
        euint8 guess; // 0 = unset, 1 = BIG, 2 = SMALL
        euint64 reward;
        ebool won;
        ebool canPlay;
        bool resolved;
        bool exists;
    }

    mapping(address => euint64) private balances;
    mapping(address => Round) private rounds;
    mapping(address => bool) private joined;

    event PointsPurchased(address indexed player, uint256 ethSpent, uint64 pointsMinted);
    event RoundStarted(address indexed player);
    event RoundFinished(address indexed player, bytes32 wonHandle);

    /// @notice Buy encrypted points using ETH (1 ETH = 100,000 points).
    function purchasePoints() external payable {
        require(msg.value > 0, "ETH required");

        uint256 mintedPoints = (msg.value * POINTS_PER_ETH) / 1 ether;
        require(mintedPoints > 0, "Amount too small");
        require(mintedPoints <= type(uint64).max, "Points overflow");

        euint64 minted = FHE.asEuint64(uint64(mintedPoints));
        euint64 updated = FHE.add(balances[msg.sender], minted);

        balances[msg.sender] = updated;
        joined[msg.sender] = true;

        // Grant ACL permissions so the contract and player can access their encrypted balance.
        FHE.allowThis(updated);
        FHE.allow(updated, msg.sender);

        emit PointsPurchased(msg.sender, msg.value, uint64(mintedPoints));
    }

    /// @notice Start a new dice round and pay the wager from the encrypted balance.
    function startRound() external {
        require(joined[msg.sender], "Purchase points first");

        Round storage round = rounds[msg.sender];
        require(round.resolved || !round.exists, "Finish current round");

        euint64 playerBalance = balances[msg.sender];
        ebool canPlay = FHE.ge(playerBalance, FHE.asEuint64(WAGER_COST));
        euint64 wagerValue = FHE.select(canPlay, FHE.asEuint64(WAGER_COST), FHE.asEuint64(0));

        euint64 updatedBalance = FHE.sub(playerBalance, wagerValue);
        balances[msg.sender] = updatedBalance;

        // Roll encrypted dice (1-6).
        euint8 dieA = FHE.add(FHE.rem(FHE.randEuint8(), uint8(6)), FHE.asEuint8(1));
        euint8 dieB = FHE.add(FHE.rem(FHE.randEuint8(), uint8(6)), FHE.asEuint8(1));

        rounds[msg.sender] = Round({
            dieA: dieA,
            dieB: dieB,
            guess: FHE.asEuint8(0),
            reward: FHE.asEuint64(0),
            won: FHE.asEbool(false),
            canPlay: canPlay,
            resolved: false,
            exists: true
        });

        // Allow access to encrypted round data for the player and contract.
        FHE.allowThis(updatedBalance);
        FHE.allow(updatedBalance, msg.sender);
        FHE.allowThis(dieA);
        FHE.allow(dieA, msg.sender);
        FHE.allowThis(dieB);
        FHE.allow(dieB, msg.sender);
        FHE.allowThis(canPlay);
        FHE.allow(canPlay, msg.sender);

        emit RoundStarted(msg.sender);
    }

    /// @notice Submit an encrypted BIG(1) or SMALL(2) guess for the active round.
    /// @param encryptedGuess Encrypted guess value (1 for BIG, 2 for SMALL).
    /// @param inputProof Encryption proof for the guess.
    function submitGuess(externalEuint8 encryptedGuess, bytes calldata inputProof) external {
        Round storage round = rounds[msg.sender];
        require(round.exists && !round.resolved, "No active round");

        euint8 guess = FHE.fromExternal(encryptedGuess, inputProof);
        FHE.allowThis(guess);
        FHE.allow(guess, msg.sender);

        euint16 total = FHE.add(FHE.asEuint16(round.dieA), FHE.asEuint16(round.dieB));

        ebool isBig = FHE.ge(total, FHE.asEuint16(7));
        euint16 guessAs16 = FHE.asEuint16(guess);
        ebool guessedBig = FHE.eq(guessAs16, FHE.asEuint16(1));
        ebool guessedSmall = FHE.eq(guessAs16, FHE.asEuint16(2));

        ebool correct = FHE.or(FHE.and(isBig, guessedBig), FHE.and(FHE.not(isBig), guessedSmall));
        ebool eligibleWin = FHE.and(round.canPlay, correct);
        euint64 payout = FHE.select(eligibleWin, FHE.asEuint64(WIN_REWARD), FHE.asEuint64(0));
        euint64 newBalance = FHE.add(balances[msg.sender], payout);

        balances[msg.sender] = newBalance;
        round.guess = guess;
        round.reward = payout;
        round.won = eligibleWin;
        round.resolved = true;

        // Grant ACL to the player for the updated state.
        FHE.allowThis(newBalance);
        FHE.allow(newBalance, msg.sender);
        FHE.allowThis(round.guess);
        FHE.allow(round.guess, msg.sender);
        FHE.allowThis(round.reward);
        FHE.allow(round.reward, msg.sender);
        FHE.allowThis(round.won);
        FHE.allow(round.won, msg.sender);
        FHE.allowThis(round.canPlay);
        FHE.allow(round.canPlay, msg.sender);

        emit RoundFinished(msg.sender, ebool.unwrap(eligibleWin));
    }

    /// @notice Get a player's encrypted point balance.
    /// @param player Address to query.
    /// @return Encrypted balance.
    function getEncryptedBalance(address player) external view returns (euint64) {
        return balances[player];
    }

    /// @notice Get round info for a player.
    /// @param player Address to query.
    /// @return dieA First die, dieB second die, guess submitted guess, reward payout, won outcome flag, resolved status, exists flag.
    function getRound(
        address player
    ) external view returns (euint8, euint8, euint8, euint64, ebool, ebool, bool, bool) {
        Round storage round = rounds[player];
        return (
            round.dieA,
            round.dieB,
            round.guess,
            round.reward,
            round.won,
            round.canPlay,
            round.resolved,
            round.exists
        );
    }

    /// @notice Check whether the address has purchased points.
    /// @param player Address to query.
    function hasJoined(address player) external view returns (bool) {
        return joined[player];
    }

    /// @notice Return the wager and reward constants for the frontend.
    function stakeConfig() external pure returns (uint64 wager, uint64 reward) {
        return (WAGER_COST, WIN_REWARD);
    }
}
