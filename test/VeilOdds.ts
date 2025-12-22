import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { VeilOdds, VeilOdds__factory } from "../types";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Signers = {
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

const toHandle = (value: any) => {
  const hexValue =
    typeof value === "string" && value.startsWith("0x")
      ? value
      : ethers.toBeHex(value);
  return ethers.zeroPadValue(hexValue, 32);
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("VeilOdds")) as VeilOdds__factory;
  const contract = (await factory.deploy()) as VeilOdds;
  const contractAddress = await contract.getAddress();

  return { contract, contractAddress };
}

describe("VeilOdds", function () {
  let signers: Signers;
  let contract: VeilOdds;
  let contractAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { alice: ethSigners[0], bob: ethSigners[1] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      this.skip();
    }

    ({ contract, contractAddress } = await deployFixture());
  });

  it("mints encrypted points on purchase", async function () {
    const ethToSend = ethers.parseEther("1");
    await contract.connect(signers.alice).purchasePoints({ value: ethToSend });

    const encryptedBalance = await contract.getEncryptedBalance(signers.alice.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      contractAddress,
      signers.alice,
    );

    expect(clearBalance).to.eq(100000n);
  });

  it("deducts wager and stores dice when starting a round", async function () {
    const ethToSend = ethers.parseEther("1");
    await contract.connect(signers.alice).purchasePoints({ value: ethToSend });

    const balanceBefore = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      await contract.getEncryptedBalance(signers.alice.address),
      contractAddress,
      signers.alice,
    );

    await contract.connect(signers.alice).startRound();
    const round = await contract.getRound(signers.alice.address);

    const balanceAfter = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      await contract.getEncryptedBalance(signers.alice.address),
      contractAddress,
      signers.alice,
    );

    const dieA = await fhevm.userDecryptEuint(FhevmType.euint8, toHandle(round[0]), contractAddress, signers.alice);
    const dieB = await fhevm.userDecryptEuint(FhevmType.euint8, toHandle(round[1]), contractAddress, signers.alice);

    expect(balanceAfter).to.eq(balanceBefore - 1000n);
    expect(round[6]).to.be.false; // resolved flag
    expect(round[7]).to.be.true; // exists flag
    const canPlay = await fhevm.userDecryptEbool(toHandle(round[5]), contractAddress, signers.alice);
    expect(canPlay).to.be.true;
    expect(dieA).to.be.gte(1n);
    expect(dieA).to.be.lte(6n);
    expect(dieB).to.be.gte(1n);
    expect(dieB).to.be.lte(6n);
  });

  it("pays reward on correct guess", async function () {
    const ethToSend = ethers.parseEther("1");
    await contract.connect(signers.alice).purchasePoints({ value: ethToSend });
    await contract.connect(signers.alice).startRound();

    const roundBeforeGuess = await contract.getRound(signers.alice.address);
    const dieA = await fhevm.userDecryptEuint(FhevmType.euint8, toHandle(roundBeforeGuess[0]), contractAddress, signers.alice);
    const dieB = await fhevm.userDecryptEuint(FhevmType.euint8, toHandle(roundBeforeGuess[1]), contractAddress, signers.alice);
    const total = Number(dieA + dieB);

    const guessValue = total >= 7 ? 1 : 2;
    const encryptedGuess = await fhevm
      .createEncryptedInput(contractAddress, signers.alice.address)
      .add8(guessValue)
      .encrypt();

    await contract.connect(signers.alice).submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);

    const roundAfter = await contract.getRound(signers.alice.address);
    const resolvedReward = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      toHandle(roundAfter[3]),
      contractAddress,
      signers.alice,
    );
    const resolvedWon = await fhevm.userDecryptEbool(toHandle(roundAfter[4]), contractAddress, signers.alice);
    const balanceAfter = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      await contract.getEncryptedBalance(signers.alice.address),
      contractAddress,
      signers.alice,
    );

    expect(roundAfter[6]).to.be.true; // resolved
    expect(resolvedWon).to.be.true;
    expect(resolvedReward).to.eq(10000n);
    expect(balanceAfter).to.eq(100000n - 1000n + 10000n);
  });
});
