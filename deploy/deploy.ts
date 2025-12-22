import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const configuredAccounts = hre.network.config.accounts;
  if (hre.network.name === "sepolia" && Array.isArray(configuredAccounts) && configuredAccounts.length === 0) {
    throw new Error("Set PRIVATE_KEY in .env to deploy VeilOdds on Sepolia");
  }

  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployedVeilOdds = await deploy("VeilOdds", {
    from: deployer,
    log: true,
  });

  console.log(`VeilOdds contract: `, deployedVeilOdds.address);
};
export default func;
func.id = "deploy_veil_odds"; // id required to prevent reexecution
func.tags = ["VeilOdds"];
