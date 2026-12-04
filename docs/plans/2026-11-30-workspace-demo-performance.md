# Local workspace speed and stability

The target is the existing signed-in workspace on localhost:3190 in feat/unified-delivery-20261123. Use ordinary session traffic for verification.

## November 30 checkpoint

- The local server recorded 1,107 metadata requests for one document in a sample of 1,400 log lines. Temporary client instrumentation traced them to distinct mounts of the dashboard document viewer for the same file version. The requests were initial loads. React Flow forces a mount to measure nodes without handle bounds, then culls offscreen nodes. Recreating a viewer node without its measured dimensions discarded those bounds on subsequent canvas updates.
- Dashboard document viewers now pass their known size as measured dimensions. React Flow can retain their measured handles and cull them normally. The temporary instrumentation was removed. Ordinary file access and preview revalidation still run on their existing paths.
- Managed chat starts history restoration before its admission quote, skips discarded development-effect startups, and no longer requotes after layout-only revisions. History and managed quote reads skip unrelated saved-table discovery. The existing actor, canvas and result-source checks remain in place.
- After hot reload, two consecutive 30-second intervals saw zero requests for the affected document and zero workspace GETs. A notification action completed in each interval. The existing server continued serving on 3190. Scoped ESLint passed. Time to first pan and first keystroke were not measured.
