// Loaded into every test process (test.mjs): the launcher's data folder is a throwaway one, never the
// real profiles and versions of the person running the tests. A test may still choose its own.
import path from 'node:path';

process.env.SLASHCLIENT_HOME ??= path.resolve('.test-out', `home-${process.pid}`);
