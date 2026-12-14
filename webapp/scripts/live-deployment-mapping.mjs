import { execFileSync } from "node:child_process";

function wranglerJson(...args) {
  return JSON.parse(execFileSync("./node_modules/.bin/wrangler", [...args, "--json"], { encoding: "utf8" }));
}

const deployment = wranglerJson("deployments", "status");
const live = deployment.versions.find((version) => version.percentage === 100);
if (!live) {
  throw new Error("Expected a single live Worker version for the production deployment.");
}

const latestUpload = wranglerJson("versions", "list")
  .sort((a, b) => b.number - a.number)
  .find(({ annotations }) => {
    const trigger = annotations?.["workers/triggered_by"];
    return !trigger || trigger === "upload" || trigger === "version_upload";
  });

// Use the adapter's normal retention when the upload history agrees with production.
if (latestUpload?.id !== live.version_id) {
  const version = wranglerJson("versions", "view", live.version_id);
  const binding = version.resources.bindings.find(({ name }) => name === "CF_DEPLOYMENT_MAPPING");
  const mapping = JSON.parse(binding.text);
  const currentBuild = Object.keys(mapping).find((id) => mapping[id] === "current");
  const candidateBuild = process.env.NEXT_DEPLOYMENT_ID;
  if (!currentBuild || !candidateBuild || candidateBuild in mapping) {
    throw new Error("The live and candidate Next.js deployment IDs must be distinct.");
  }
  mapping[currentBuild] = live.version_id;
  mapping[candidateBuild] = "current";
  console.log(JSON.stringify(mapping));
}
