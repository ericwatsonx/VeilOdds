import { FhevmType } from "@fhevm/hardhat-plugin";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

task("task:address", "Prints the VeilOdds address").setAction(async function (_taskArguments: TaskArguments, hre) {
  const { deployments } = hre;
  const veilOdds = await deployments.get("VeilOdds");
  console.log("VeilOdds address is " + veilOdds.address);
});

task("task:purchase", "Buy encrypted points with ETH (1 ETH = 100000 points)")
  .addParam("eth", "ETH amount to send")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments } = hre;
    const veilOddsDeployment = await deployments.get("VeilOdds");
    const signer = (await ethers.getSigners())[0];

    const ethValue = ethers.parseEther(taskArguments.eth);
    console.log(`Sending ${taskArguments.eth} ETH to purchasePoints...`);

    const contract = await ethers.getContractAt("VeilOdds", veilOddsDeployment.address);
    const tx = await contract.connect(signer).purchasePoints({ value: ethValue });
    await tx.wait();

    console.log(`purchasePoints tx: ${tx.hash}`);
  });

task("task:balance", "Decrypt a player's encrypted balance")
  .addOptionalParam("address", "Address to inspect (defaults to signer[0])")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, fhevm, deployments } = hre;
    await fhevm.initializeCLIApi();

    const veilOddsDeployment = await deployments.get("VeilOdds");
    const signer = (await ethers.getSigners())[0];
    const target = taskArguments.address || signer.address;
    const contract = await ethers.getContractAt("VeilOdds", veilOddsDeployment.address);

    const encBalance = await contract.getEncryptedBalance(target);
    if (encBalance === ethers.ZeroHash) {
      console.log(`Balance for ${target}: 0 points`);
      return;
    }

    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encBalance,
      veilOddsDeployment.address,
      signer,
    );
    console.log(`Balance for ${target}: ${clearBalance} points (encrypted handle: ${encBalance})`);
  });

task("task:start", "Start a new round and pay the 1000 point wager").setAction(async function (
  _taskArguments: TaskArguments,
  hre,
) {
  const { ethers, deployments } = hre;
  const veilOddsDeployment = await deployments.get("VeilOdds");
  const signer = (await ethers.getSigners())[0];
  const contract = await ethers.getContractAt("VeilOdds", veilOddsDeployment.address);

  const tx = await contract.connect(signer).startRound();
  await tx.wait();
  console.log(`startRound tx: ${tx.hash}`);
});

task("task:guess", "Submit BIG(1) or SMALL(2) guess for the active round")
  .addParam("guess", "1 for BIG, 2 for SMALL")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, fhevm, deployments } = hre;
    await fhevm.initializeCLIApi();

    const guessValue = parseInt(taskArguments.guess, 10);
    if (![1, 2].includes(guessValue)) {
      throw new Error("guess must be 1 (BIG) or 2 (SMALL)");
    }

    const veilOddsDeployment = await deployments.get("VeilOdds");
    const signer = (await ethers.getSigners())[0];
    const contract = await ethers.getContractAt("VeilOdds", veilOddsDeployment.address);

    const encryptedGuess = await fhevm
      .createEncryptedInput(veilOddsDeployment.address, signer.address)
      .add8(guessValue)
      .encrypt();

    const tx = await contract
      .connect(signer)
      .submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);
    await tx.wait();
    console.log(`submitGuess(${guessValue}) tx: ${tx.hash}`);
  });

task("task:round", "Decrypt the latest round information")
  .addOptionalParam("address", "Address to inspect (defaults to signer[0])")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, fhevm, deployments } = hre;
    await fhevm.initializeCLIApi();

    const veilOddsDeployment = await deployments.get("VeilOdds");
    const signer = (await ethers.getSigners())[0];
    const target = taskArguments.address || signer.address;
    const contract = await ethers.getContractAt("VeilOdds", veilOddsDeployment.address);

    const round = await contract.getRound(target);
    if (!round[7] /* exists flag */) {
      console.log(`No round found for ${target}`);
      return;
    }

    const dieA = await fhevm.userDecryptEuint(FhevmType.euint8, round[0], veilOddsDeployment.address, signer);
    const dieB = await fhevm.userDecryptEuint(FhevmType.euint8, round[1], veilOddsDeployment.address, signer);
    const guessValue = await fhevm.userDecryptEuint(FhevmType.euint8, round[2], veilOddsDeployment.address, signer);
    const rewardValue = await fhevm.userDecryptEuint(FhevmType.euint64, round[3], veilOddsDeployment.address, signer);
    const wonValue = await fhevm.userDecryptEbool(round[4] as string, veilOddsDeployment.address, signer);
    const canPlay = await fhevm.userDecryptEbool(round[5] as string, veilOddsDeployment.address, signer);

    console.log(`Round for ${target}`);
    console.log(`  Dice: ${Number(dieA)} + ${Number(dieB)} = ${Number(dieA) + Number(dieB)}`);
    console.log(`  Guess: ${guessValue === 1n ? "BIG" : "SMALL"}`);
    console.log(`  Resolved: ${round[6] ? "yes" : "no"} | Won: ${wonValue ? "yes" : "no"}`);
    console.log(`  Reward: ${rewardValue} points`);
    console.log(`  Wager paid: ${canPlay ? "yes" : "no"}`);
  });
