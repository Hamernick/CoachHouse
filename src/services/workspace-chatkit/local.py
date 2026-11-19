"""Start the private ChatKit service from the integration worktree root."""
import os
import secrets
from pathlib import Path

import uvicorn

if __name__ == "__main__":
    key_path = Path(".next/cache/chatkit-bridge.key")
    key_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with open(os.open(key_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as output:
            output.write(secrets.token_hex(32))
    except FileExistsError:
        pass
    os.environ.setdefault("WORKSPACE_CHATKIT_BRIDGE_KEY", key_path.read_text().strip())
    os.environ["WORKSPACE_APP_ORIGIN"] = "http://localhost:3190"
    uvicorn.run("app:app", host="127.0.0.1", port=3192, access_log=False)
