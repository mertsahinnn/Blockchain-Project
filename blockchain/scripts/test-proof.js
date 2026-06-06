const snarkjs = require("snarkjs");
const fs = require("fs");
const path = require("path");

async function testProof() {
  const secretsPath = path.join(__dirname, "..", "..", "frontend", "src", "contracts", "voter-secrets.json");
  const data = JSON.parse(fs.readFileSync(secretsPath, "utf-8"));
  
  const voter = data.voters[0];
  const inputs = {
    secret: voter.secret,
    pathElements: voter.pathElements,
    pathIndices: voter.pathIndices,
    merkleRoot: data.merkleRoot,
    nullifierHash: voter.nullifierHash,
    candidateId: 0
  };

  const wasmPath = path.join(__dirname, "..", "..", "frontend", "public", "circuits", "VoterEligibility.wasm");
  const zkeyPath = path.join(__dirname, "..", "..", "frontend", "public", "circuits", "VoterEligibility_0001.zkey");

  console.log("Inputs:", inputs);
  try {
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(inputs, wasmPath, zkeyPath);
    console.log("Proof successful!");
    console.log("Public Signals:", publicSignals);
  } catch(e) {
    console.error("Proof failed:", e);
  }
}

testProof();
