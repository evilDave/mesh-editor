# Archived mesh editor issues

Issues from [issues.md](issues.md) that have been fixed or closed, newest first, with the commit that closed each.

<!-- Format:
### ME-XX Title
Fixed in <commit>. One line on what was done, or why it was closed without a fix.
-->

### ME-01 CLI server crashes on a malformed URL

Fixed in 7661562. `serveStatic` answers 400 when the path cannot be decoded, and its caller now catches any other
error and answers 500, so a bad request can no longer end the process.
