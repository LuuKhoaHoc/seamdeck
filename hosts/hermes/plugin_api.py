"""Forward Hermes JSON-RPC requests to the existing local seamdeck daemon."""

import json
import os
from pathlib import Path
import socket
import tempfile

MAX_REQUEST = 8 * 1024 * 1024
TIMEOUT = 35


def socket_path():
    runtime = Path(os.environ.get("XDG_RUNTIME_DIR", ""))
    if runtime.is_absolute():
        return runtime / "seamdeck" / "serve.sock"
    uid = Path.home().stat().st_uid
    return Path(tempfile.gettempdir()) / f"seamdeck-{uid}" / "serve.sock"


def error(request_id, code, kind, message):
    return {"jsonrpc": "2.0", "id": request_id, "error": {
        "code": code, "message": message, "data": {"kind": kind},
    }}


def exchange(stream, request):
    line = json.dumps(request, ensure_ascii=False, allow_nan=False).encode() + b"\n"
    if len(line) > MAX_REQUEST:
        raise ValueError("Request too large")
    stream.write(line)
    stream.flush()
    reply = stream.readline()
    if not reply:
        raise OSError("seamdeck serve closed the connection")
    response = json.loads(reply)
    if not isinstance(response, dict) or response.get("id") != request["id"]:
        raise OSError("Unexpected reply from seamdeck serve")
    return response


def dispatch(request: dict):
    request_id = request.get("id")
    method = request.get("method")
    if request.get("jsonrpc") != "2.0" or request_id is None or not isinstance(method, str):
        return error(request_id, -32600, "InvalidRequest", "Expected a JSON-RPC request with an id")
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
            connection.settimeout(TIMEOUT)
            connection.connect(str(socket_path()))
            with connection.makefile("rwb") as stream:
                hello = exchange(stream, {"jsonrpc": "2.0", "id": "hermes-hello", "method": "hello",
                                          "params": {"host": "hermes", "requires": ">=1.0 <2"}})
                if "error" in hello:
                    return {**hello, "id": request_id}
                return exchange(stream, request)
    except OSError:
        return error(request_id, -32000, "Bridge", "Cannot reach seamdeck serve. Check that it is running.")
    except (ValueError, TypeError):
        return error(request_id, -32600, "InvalidRequest", "Invalid or oversized JSON-RPC message")
