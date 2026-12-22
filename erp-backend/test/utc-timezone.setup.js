// Same frame as production (see src/common/utc-timezone.ts); runs in the parent before workers fork.
module.exports = async () => {
  process.env.TZ = 'UTC';
};
