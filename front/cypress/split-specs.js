// Splits the specs between the Cypress jobs of the CI (.github/workflows/docker-pr-build.yml).
//
// Each job starts its own Gladys server on a fresh database and runs its share of the specs, given by
// SPEC_SHARD="<job>/<number of jobs>" (e.g. "1/2"). To see the share of a job:
//   node cypress/split-specs.js 1/2
//
// The signup specs run first in job 1: the interactive signup flow only works on a fresh instance.
// Every other spec logs in through cy.login(), which creates the account through the API when the
// instance is not configured yet, so it can run in any job.
//
// The size of a spec file stands for its duration (both grow with the number of tests): the largest
// spec goes to the job with the least to run, then the next one, and so on. No list of durations to
// keep up to date, and a new spec is taken into account on its own.
const fs = require('fs');
const path = require('path');

const SPECS_FOLDER = path.join(__dirname, 'e2e');
const SIGNUP_FOLDER = path.join(SPECS_FOLDER, 'routes', '0-signup');

const findSpecs = folder =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const entryPath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      return findSpecs(entryPath);
    }
    return entry.name.endsWith('.cy.js') ? [entryPath] : [];
  });

const parseShard = shard => {
  const match = /^(\d+)\/(\d+)$/.exec(shard);
  const job = match ? Number(match[1]) : 0;
  const jobs = match ? Number(match[2]) : 0;
  if (job < 1 || job > jobs) {
    throw new Error(`SPEC_SHARD must look like "1/2" (job / number of jobs), got "${shard}"`);
  }
  return { job, jobs };
};

// The absolute paths of the specs of a job, in the order Cypress runs them
const specsOfShard = shard => {
  const { job, jobs } = parseShard(shard);
  const specs = findSpecs(SPECS_FOLDER)
    .sort()
    .map(spec => ({ spec, size: fs.statSync(spec).size }));
  const isSignup = spec => spec.startsWith(`${SIGNUP_FOLDER}${path.sep}`);

  const shards = Array.from({ length: jobs }, () => ({ specs: [], size: 0 }));
  specs
    .filter(({ spec }) => isSignup(spec))
    .forEach(({ spec, size }) => {
      shards[0].specs.push(spec);
      shards[0].size += size;
    });
  specs
    .filter(({ spec }) => !isSignup(spec))
    .sort((a, b) => b.size - a.size)
    .forEach(({ spec, size }) => {
      const lightest = shards.reduce((min, current) => (current.size < min.size ? current : min));
      lightest.specs.push(spec);
      lightest.size += size;
    });

  // the signup specs first, then the others in the order of their path
  const jobSpecs = shards[job - 1].specs;
  return [...jobSpecs.filter(isSignup), ...jobSpecs.filter(spec => !isSignup(spec)).sort()];
};

if (require.main === module) {
  const specs = specsOfShard(process.argv[2] || process.env.SPEC_SHARD);
  process.stdout.write(`${specs.map(spec => path.relative(SPECS_FOLDER, spec)).join('\n')}\n`);
}

module.exports = { specsOfShard };
