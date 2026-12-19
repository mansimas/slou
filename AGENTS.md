## Never run local servers

Do not start, stop, restart, reload, or take over any local server or other local process that listens on a port. This applies to development servers, previews, watch commands that start a server, and background or temporary servers. The user manages local servers from their own terminal. You may inspect ports and logs and send read-only requests to a server the user already started. If a change requires a restart, tell the user which server they need to restart.

## Never deploy, commit, or run projects

Do not deploy or publish project changes to any environment. Do not create Git commits or push changes. Do not run projects, including app entry points, development servers, previews, and background processes. The user handles deployment, commits, and execution. Use code inspection, existing logs, and read-only requests to services the user has already started.
