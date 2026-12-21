/** vendored casu plug-in for roland-rack: declares local facts only; casu declares policy/gates. generated 2026-12-20 from deploy-budget registry + repo listing (doctor debt batch); type is casu inference, correct it here if wrong. */
export default {
  "project": "roland-rack",
  "type": "static",
  "tier": "personal-canonical",
  "traits": [],
  "workpaths": [
    "doctor-core",
    "deploy-routes"
  ],
  "kb": [
    "deploy",
    "manifest",
    "vercel-exit"
  ],
  "doctorChecks": [
    "index",
    "docs",
    "tests",
    "plugin",
    "git-enrollment",
    "discord-git-logging"
  ],
  "locations": {
    "index": "index.md",
    "plugin": "casu-plugin.js",
    "readme": "README.md",
    "tests": "tests/"
  },
  "hosts": {
    "roland-rack": {
      "canonical": "roland-rack.casuconsulto.click",
      "preview": "roland-rack.preview.casuconsulto.click"
    }
  },
  "channels": [
    "preview"
  ],
  "preview_mode": "generic",
  "rollback": "casu deploy rollback <project> preview (previous known-good, new token); canonical: switch back / previous bundle (casu kb rollback)"
};
