#!/usr/bin/env python3
"""Build and load a generated remote in Chromium, including a watch rebuild."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import re
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
from threading import Thread
import time

from playwright.sync_api import expect, sync_playwright


SCRIPTS = Path(__file__).resolve().parent


def wait_for_build(process, ready):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Vite exited during startup or rebuild ({process.returncode})")
        if ready():
            return
        time.sleep(0.2)
    raise TimeoutError("Timed out waiting for Vite to finish the watch build")


def check_browser(remote, host, rebuild):
    with sync_playwright() as pw:
        executable = (
            None if Path(pw.chromium.executable_path).exists() else shutil.which("chromium")
        )
        browser = pw.chromium.launch(executable_path=executable)
        page = browser.new_page()
        errors, calls = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def config(route):
            calls.append(route.request.headers.get("authorization"))
            if len(calls) == 1:
                route.fulfill(status=502, content_type="text/html", body="Unavailable")
            else:
                route.fulfill(json={"enabled": True})

        page.route("**/api/care_check/config/", config)
        page.goto(remote)
        expect(page.get_by_role("heading")).to_have_text("Care Check")
        expect(page.get_by_role("alert")).to_be_visible()
        page.get_by_role("button", name="Try again").click()
        expect(page.get_by_role("status")).to_have_text("Plugin enabled")

        page.add_init_script("""
          localStorage.setItem("care_access_token", "test-staff");
          localStorage.setItem("care_patient_token", JSON.stringify({token: "test-patient"}));
        """)
        page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)

        def check_host(title):
            page.goto(host)
            page.get_by_role("link", name="Open Care Check").click()
            expect(page.get_by_role("heading")).to_have_text(title)
            expect(page.get_by_role("status")).to_have_text("Plugin enabled")
            assert page.evaluate("window.client.getQueryData(['care_check','config'])") == {
                "enabled": True
            }
            expect(page.locator(".care-check-container .p-6")).to_have_css("padding", "24px")

        check_host("Care Check")
        rebuild()
        check_host("Rebuilt")
        assert calls == [None, None, "Bearer test-staff", "Bearer test-staff"], calls
        assert not errors, errors
        browser.close()


def run(workspace):
    with ThreadingHTTPServer(
        ("127.0.0.1", 0),
        partial(SimpleHTTPRequestHandler, directory=workspace / "care_check_fe/host/dist"),
    ) as server:
        host = f"http://127.0.0.1:{server.server_port}"
        subprocess.run(
            [
                SCRIPTS / "new-plugin.sh",
                "--frontend-only",
                "--name",
                "check",
                "--out",
                workspace,
                "--api-url",
                host,
            ],
            check=True,
        )
        plugin = workspace / "care_check_fe"
        subprocess.run(["npm", "install", "--no-audit", "--no-fund"], cwd=plugin, check=True)
        subprocess.run(["npm", "run", "build"], cwd=plugin, check=True)
        # Remove the production build so stale assets cannot satisfy the test.
        shutil.rmtree(plugin / "dist")
        port = int(re.search(r"port:\s*(\d+)", (plugin / "vite.config.ts").read_text())[1])
        remote = f"http://127.0.0.1:{port}"
        fixture = plugin / "host"
        fixture.mkdir()
        shutil.copyfile(SCRIPTS / "frontend-host.jsx", fixture / "main.jsx")
        (fixture / "index.html").write_text(
            '<div id="root"></div><script type="module" src="/main.jsx"></script>'
        )
        subprocess.run(
            [plugin / "node_modules/.bin/vite", "build", "--target", "esnext"],
            cwd=fixture,
            env={**os.environ, "VITE_REMOTE": remote},
            check=True,
        )
        Thread(target=server.serve_forever, daemon=True).start()
        process = subprocess.Popen(["node", "dev.mjs"], cwd=plugin)
        try:

            def listening():
                with socket.socket() as probe:
                    return probe.connect_ex(("127.0.0.1", port)) == 0

            def rebuild():
                page = plugin / "src/pages/ExamplePage.tsx"
                entry = plugin / "dist/assets/remoteEntry.js"
                before = entry.read_bytes()
                text = page.read_text()
                updated = text.replace('t("check__page_title")', '"Rebuilt"')
                assert updated != text, "Could not find the example page title"
                page.write_text(updated)

                def rebuilt():
                    try:
                        bundle = entry.read_bytes()
                        return (
                            bool(bundle)
                            and bundle != before
                            and any(
                                "Rebuilt" in path.read_text()
                                for path in entry.parent.glob("ExamplePage-*.js")
                            )
                        )
                    except FileNotFoundError:
                        return False  # Vite is still replacing the previous build.

                wait_for_build(process, rebuilt)

            wait_for_build(process, listening)
            check_browser(remote, host, rebuild)
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
                raise
            finally:
                server.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(Path(directory))
    print("Standalone, federation, routing, query cache and rebuild checks passed.")
