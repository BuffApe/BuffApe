// The snapshot's memory floor must not depend on the machine running the tests.
process.env.APE_SNAPSHOT_MIN_FREE_MB ??= '0';
