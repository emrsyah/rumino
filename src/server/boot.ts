// Imported by every server route: boards are read from and saved to disk (see harness/persist.ts).
import { installPersistence } from '#/harness/persist'

installPersistence()
