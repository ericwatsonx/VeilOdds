import { useEffect, useMemo, useState } from 'react';
import { Contract, ethers } from 'ethers';
import { useAccount, useReadContract } from 'wagmi';
import {  zeroHash } from 'viem';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { Header } from './Header';
import { CONTRACT_ABI, CONTRACT_ADDRESS } from '../config/contracts';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { useEthersSigner } from '../hooks/useEthersSigner';
import '../styles/Game.css';

type DecryptedState = {
  balance?: bigint;
  dieA?: bigint;
  dieB?: bigint;
  guess?: bigint;
  reward?: bigint;
  won?: boolean;
  canPlay?: boolean;
  resolved?: boolean;
  exists?: boolean;
};

type RoundTuple = readonly [`0x${string}`, `0x${string}`, `0x${string}`, `0x${string}`, `0x${string}`, `0x${string}`, boolean, boolean];

export function GamePage() {
  const { address, isConnected } = useAccount();
  const signerPromise = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();

  const [ethAmount, setEthAmount] = useState('0.05');
  const [actionMessage, setActionMessage] = useState('');
  const [isActing, setIsActing] = useState(false);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [decrypted, setDecrypted] = useState<DecryptedState>({});

  const contractReady = true;

  const { data: joinedData, refetch: refetchJoined } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'hasJoined',
    args: address ? [address] : undefined,
    query: { enabled: !!address && contractReady },
  });

  const { data: balanceHandle, refetch: refetchBalance } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getEncryptedBalance',
    args: address ? [address] : undefined,
    query: { enabled: !!address && contractReady },
  });

  const { data: roundData, refetch: refetchRound } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getRound',
    args: address ? [address] : undefined,
    query: { enabled: !!address && contractReady },
  });

  const { data: stakeData } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'stakeConfig',
    query: { enabled: contractReady },
  });

  const joined = useMemo(() => Boolean(joinedData), [joinedData]);
  const wagerCost = useMemo(
    () => (stakeData ? Number((stakeData as readonly [bigint, bigint])[0]) : 1000),
    [stakeData],
  );
  const rewardSize = useMemo(
    () => (stakeData ? Number((stakeData as readonly [bigint, bigint])[1]) : 10000),
    [stakeData],
  );
  const roundTuple = roundData as RoundTuple | undefined;

  useEffect(() => {
    setActionMessage('');
    if (!contractReady) {
      setActionMessage('Deploy VeilOdds to Sepolia and set CONTRACT_ADDRESS to play.');
    }
  }, [isConnected, contractReady]);

  const refreshState = async () => {
    if (!contractReady) return;
    await Promise.all([refetchBalance(), refetchRound(), refetchJoined()]);
  };

  const handlePurchase = async () => {
    if (!contractReady) {
      setActionMessage('Contract address is not configured.');
      return;
    }
    if (!address) {
      setActionMessage('Connect your wallet first.');
      return;
    }
    if (!signerPromise) {
      setActionMessage('Wallet signer unavailable.');
      return;
    }
    const parsedValue = Number(ethAmount);
    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      setActionMessage('Enter a positive ETH amount.');
      return;
    }

    try {
      setIsActing(true);
      setActionMessage('Submitting purchase transaction...');
      const signer = await signerPromise;
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.purchasePoints({ value: ethers.parseEther(ethAmount) });
      await tx.wait();
      setActionMessage('Points minted. Decrypt to view your balance.');
      await refreshState();
    } catch (error) {
      console.error(error);
      setActionMessage('Failed to purchase points.');
    } finally {
      setIsActing(false);
    }
  };

  const handleStartRound = async () => {
    if (!contractReady) {
      setActionMessage('Contract address is not configured.');
      return;
    }
    if (!signerPromise) {
      setActionMessage('Wallet signer unavailable.');
      return;
    }
    try {
      setIsActing(true);
      setActionMessage('Starting a new round...');
      const signer = await signerPromise;
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.startRound();
      await tx.wait();
      setActionMessage('Round started. Dice rolled privately.');
      await refreshState();
    } catch (error) {
      console.error(error);
      setActionMessage('Failed to start a round.');
    } finally {
      setIsActing(false);
    }
  };

  const submitGuess = async (guessValue: 1 | 2) => {
    if (!contractReady) {
      setActionMessage('Contract address is not configured.');
      return;
    }
    if (!instance || !signerPromise) {
      setActionMessage('Encryption service or signer unavailable.');
      return;
    }
    try {
      setIsActing(true);
      setActionMessage(`Submitting ${guessValue === 1 ? 'BIG' : 'SMALL'} guess...`);
      const signer = await signerPromise;
      const encryptedGuess = await instance.createEncryptedInput(CONTRACT_ADDRESS, signer.address).add8(guessValue).encrypt();
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);
      await tx.wait();
      setActionMessage('Guess submitted. Decrypt to see the outcome.');
      await refreshState();
    } catch (error) {
      console.error(error);
      setActionMessage('Failed to submit guess.');
    } finally {
      setIsActing(false);
    }
  };

  const decryptGameState = async () => {
    if (!instance || !address || !roundTuple || !signerPromise || !contractReady) {
      return;
    }

    try {
      setIsDecrypting(true);
      const signer = await signerPromise;
      const handleContractPairs: { handle: string; contractAddress: string }[] = [];

      if (balanceHandle && balanceHandle !== zeroHash) {
        handleContractPairs.push({ handle: balanceHandle as string, contractAddress: CONTRACT_ADDRESS });
      }

      if (roundTuple[7]) {
        const [h0, h1, h2, h3, h4, h5] = roundTuple;
        [h0, h1, h2, h3, h4, h5].forEach((h) => {
          handleContractPairs.push({ handle: h, contractAddress: CONTRACT_ADDRESS });
        });
      }

      if (handleContractPairs.length === 0) {
        setDecrypted({
          resolved: roundTuple[6],
          exists: roundTuple[7],
        });
        return;
      }

      const keypair = instance.generateKeypair();
      const contractAddresses = [CONTRACT_ADDRESS];
      const startTimeStamp = Math.floor(Date.now() / 1000).toString();
      const durationDays = '10';
      const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimeStamp, durationDays);

      const signature = await signer.signTypedData(
        eip712.domain,
        { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
        eip712.message,
      );

      const result = await instance.userDecrypt(
        handleContractPairs,
        keypair.privateKey,
        keypair.publicKey,
        signature.replace('0x', ''),
        contractAddresses,
        signer.address,
        startTimeStamp,
        durationDays,
      );

      const nextState: DecryptedState = {
        resolved: roundTuple[6],
        exists: roundTuple[7],
      };

      if (balanceHandle && balanceHandle !== zeroHash) {
        const clearBalance = result[balanceHandle as string];
        nextState.balance = clearBalance !== undefined ? BigInt(clearBalance) : undefined;
      }

      if (roundTuple[7]) {
        const dieAHandle = roundTuple[0];
        const dieBHandle = roundTuple[1];
        const guessHandle = roundTuple[2];
        const rewardHandle = roundTuple[3];
        const wonHandle = roundTuple[4];
        const canPlayHandle = roundTuple[5];
        nextState.dieA = result[dieAHandle] !== undefined ? BigInt(result[dieAHandle]) : undefined;
        nextState.dieB = result[dieBHandle] !== undefined ? BigInt(result[dieBHandle]) : undefined;
        nextState.guess = result[guessHandle] !== undefined ? BigInt(result[guessHandle]) : undefined;
        nextState.reward = result[rewardHandle] !== undefined ? BigInt(result[rewardHandle]) : undefined;
        const wonValue = result[wonHandle];
        nextState.won = typeof wonValue === 'boolean' ? wonValue : Boolean(Number(wonValue));
        const canPlayValue = result[canPlayHandle];
        nextState.canPlay = typeof canPlayValue === 'boolean' ? canPlayValue : Boolean(Number(canPlayValue));
      }

      setDecrypted(nextState);
    } catch (error) {
      console.error(error);
      setActionMessage('Decryption failed. Please retry.');
    } finally {
      setIsDecrypting(false);
    }
  };

  const hasActiveRound = contractReady && !!roundTuple && roundTuple[7] && !roundTuple[6];
  const lastOutcome =
    decrypted.canPlay === false
      ? 'No stake'
      : decrypted.resolved && decrypted.won !== undefined
        ? decrypted.won
          ? 'Win'
          : 'Miss'
        : 'Awaiting guess';

  return (
    <div className="vo-shell">
      <Header />

      <main className="vo-main">
        <section className="vo-hero">
          <div>
            <p className="eyebrow">Zama encrypted dice</p>
            <h1>Play VeilOdds</h1>
            <p className="lede">
              Swap ETH for shielded points, roll two private dice, and guess BIG (1) or SMALL (2). Win {rewardSize} points on
              a correct call — every round costs {wagerCost} points.
            </p>
            <div className="hero-tags">
              <span>FHE-secured</span>
              <span>Chain randomness</span>
              <span>No local storage</span>
            </div>
          </div>
          <div className="hero-card">
            <div className="hero-row">
              <span>Exchange</span>
              <strong>1 ETH → 100,000 pts</strong>
            </div>
            <div className="hero-row">
              <span>Wager</span>
              <strong>{wagerCost} pts</strong>
            </div>
            <div className="hero-row">
              <span>Reward</span>
              <strong>{rewardSize} pts</strong>
            </div>
            <div className="hero-row">
              <span>Network</span>
              <strong>Sepolia</strong>
            </div>
          </div>
        </section>

        <section className="vo-grid">
          <div className="vo-card">
            <div className="card-header">
              <div>
                <p className="eyebrow">Step 1</p>
                <h3>Buy encrypted points</h3>
              </div>
              <ConnectButton />
            </div>
            <div className="field-row">
              <label>ETH to swap</label>
              <div className="field-input">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={ethAmount}
                  onChange={(e) => setEthAmount(e.target.value)}
                  placeholder="0.05"
                />
                <button onClick={handlePurchase} disabled={isActing || !contractReady}>
                  Mint points
                </button>
              </div>
            </div>
            <p className="hint">Points are Zama-encrypted on-chain; decrypt to view them locally.</p>
          </div>

          <div className="vo-card">
            <div className="card-header">
              <div>
                <p className="eyebrow">Step 2</p>
                <h3>Play a round</h3>
              </div>
              <div className="pill">{hasActiveRound ? 'Round active' : 'Ready'}</div>
            </div>
            <div className="action-row">
              <button onClick={handleStartRound} disabled={isActing || !joined || !contractReady}>
                Roll dice & pay wager
              </button>
              <div className="hint">Requires at least {wagerCost} points.</div>
            </div>
            <div className="action-row guesses">
              <button onClick={() => submitGuess(1)} disabled={isActing || !hasActiveRound}>
                Guess BIG (≥7)
              </button>
              <button onClick={() => submitGuess(2)} disabled={isActing || !hasActiveRound}>
                Guess SMALL (≤6)
              </button>
            </div>
            <p className="hint">Guesses are encrypted before being sent on-chain.</p>
          </div>

          <div className="vo-card span-2">
            <div className="card-header">
              <div>
                <p className="eyebrow">Step 3</p>
                <h3>Decrypt on-chain state</h3>
              </div>
              <button
                className="ghost"
                onClick={decryptGameState}
                disabled={isDecrypting || zamaLoading || !address || !contractReady}
              >
                {isDecrypting ? 'Decrypting...' : 'Decrypt now'}
              </button>
            </div>

            <div className="state-grid">
              <div>
                <p className="label">Points</p>
                <p className="value">{decrypted.balance !== undefined ? `${decrypted.balance} pts` : 'Encrypted'}</p>
              </div>
              <div>
                <p className="label">Dice</p>
                <p className="value">
                  {decrypted.dieA !== undefined && decrypted.dieB !== undefined
                    ? `${decrypted.dieA} + ${decrypted.dieB} = ${decrypted.dieA + decrypted.dieB}`
                    : 'Hidden'}
                </p>
              </div>
              <div>
                <p className="label">Your guess</p>
                <p className="value">
                  {decrypted.guess === 1n ? 'BIG' : decrypted.guess === 2n ? 'SMALL' : 'Not submitted'}
                </p>
              </div>
              <div>
                <p className="label">Outcome</p>
                <p className="value">{lastOutcome}</p>
              </div>
              <div>
                <p className="label">Reward</p>
                <p className="value">
                  {decrypted.reward !== undefined ? `${decrypted.reward} pts` : hasActiveRound ? 'Pending' : '—'}
                </p>
              </div>
              <div>
                <p className="label">Status</p>
                <p className="value">
                  {decrypted.exists
                    ? decrypted.canPlay === false
                      ? 'Insufficient points'
                      : decrypted.resolved
                        ? 'Round settled'
                        : 'Awaiting guess'
                    : 'No round'}
                </p>
              </div>
            </div>

            <div className="status-banner">
              <div>
                <p className="eyebrow">Status</p>
                <p className="value">{actionMessage || (zamaError ? 'Relayer unavailable' : 'Ready')}</p>
              </div>
              <div>
                <p className="eyebrow">Encryption</p>
                <p className="value">{zamaLoading ? 'Preparing relayer...' : 'Live'}</p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
