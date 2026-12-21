import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("SaveLadyModule", (m) => {
  const saveLady = m.contract("SaveLady");
  return { saveLady };
});
