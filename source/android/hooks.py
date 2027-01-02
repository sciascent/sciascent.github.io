#!/usr/bin/env python3
"""Fit the classes in android/src into the app's disassembled code (smali), at seven places.

  1. LocalServer.route()                 /api/inbox is answered by Inbox and /api/keep by Keep (after the host and token checks)
  2. WebActivity$Chrome.onShowFileChooser()   "Take photo" opens the camera; a field for pictures offers only pictures
  3. WebActivity.onActivityResult()      hands the camera's picture to the page
  4. SuitesApp.server()                  copies of the backups go where BackupFolder says, and the earlier ones are moved there
  5. WebActivity.onCreate()              BackupFolder.ask(): the storage permission of Android 9 and earlier
  6. WebActivity                         all suites in one task: OneApp opens them, leads back, and knows which is in front
  7. WebActivity.configure()             the pages get window.SuitesPhone (Phone): reminders and updates

  python android/hooks.py path/to/smali/io/researchsuites/app

Running it twice changes nothing. See BUILD.md for the whole procedure.
"""
import argparse
import sys
from pathlib import Path

P = "Lio/researchsuites/app/"

INBOX = f"""    const-string v1, "/api/inbox"

    invoke-virtual {{v0, v1}}, Ljava/lang/String;->startsWith(Ljava/lang/String;)Z

    move-result v1

    if-eqz v1, :not_inbox

    iget-object v1, p1, {P}LocalServer$Request;->method:Ljava/lang/String;

    iget-object v3, p1, {P}LocalServer$Request;->query:Ljava/lang/String;

    iget-object v4, p0, {P}LocalServer;->store:{P}BackupStore;

    iget-object v4, v4, {P}BackupStore;->dir:Ljava/io/File;

    invoke-static {{v1, v0, v3, v4}}, {P}Inbox;->answer(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/io/File;)Lio/researchsuites/app/Inbox$Answer;

    move-result-object v1

    iget v2, v1, {P}Inbox$Answer;->status:I

    const-string v3, ""

    invoke-static {{v2, v3}}, {P}LocalServer$Response;->json(ILjava/lang/Object;){P}LocalServer$Response;

    move-result-object v0

    iget-object v2, v1, {P}Inbox$Answer;->type:Ljava/lang/String;

    iput-object v2, v0, {P}LocalServer$Response;->type:Ljava/lang/String;

    iget-object v2, v1, {P}Inbox$Answer;->body:[B

    iput-object v2, v0, {P}LocalServer$Response;->body:[B

    goto/16 :goto_0

    :not_inbox
"""

KEEP = f"""    const-string v1, "/api/keep"

    invoke-virtual {{v0, v1}}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result v1

    if-eqz v1, :not_keep

    iget-object v1, p1, {P}LocalServer$Request;->method:Ljava/lang/String;

    iget-object v3, p1, {P}LocalServer$Request;->query:Ljava/lang/String;

    const-string v4, "x-keep"

    invoke-virtual {{p1, v4}}, {P}LocalServer$Request;->header(Ljava/lang/String;)Ljava/lang/String;

    move-result-object v4

    invoke-static {{v1, v3, v4}}, {P}Keep;->answer(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;){P}Inbox$Answer;

    move-result-object v1

    iget v2, v1, {P}Inbox$Answer;->status:I

    const-string v3, ""

    invoke-static {{v2, v3}}, {P}LocalServer$Response;->json(ILjava/lang/Object;){P}LocalServer$Response;

    move-result-object v0

    iget-object v2, v1, {P}Inbox$Answer;->type:Ljava/lang/String;

    iput-object v2, v0, {P}LocalServer$Response;->type:Ljava/lang/String;

    iget-object v2, v1, {P}Inbox$Answer;->body:[B

    iput-object v2, v0, {P}LocalServer$Response;->body:[B

    goto/16 :goto_0

    :not_keep
"""

MIRROR = f"""    new-instance v2, {P}DownloadsMirror;

    const-string v3, "backups"

    invoke-direct {{v2, p0, v3}}, {P}DownloadsMirror;-><init>(Landroid/content/Context;Ljava/lang/String;)V

    invoke-direct {{v4, v0, v1, v2}}, {P}BackupStore;-><init>(Ljava/io/File;I{P}BackupStore$Mirror;)V
"""
FOLDER = f"""    invoke-static {{p0}}, {P}BackupFolder;->open(Landroid/content/Context;){P}BackupFolder;

    move-result-object v2

    invoke-direct {{v4, v0, v1, v2}}, {P}BackupStore;-><init>(Ljava/io/File;I{P}BackupStore$Mirror;)V

    invoke-virtual {{v2, v4}}, {P}BackupFolder;->settle({P}BackupStore;)V
"""
ASK = f"""    invoke-static {{p0}}, {P}BackupFolder;->ask(Landroid/app/Activity;)V

"""

SHOOT = f"""    iget-object v0, p0, {P}WebActivity$Chrome;->this$0:{P}WebActivity;

    invoke-static {{v0, p3}}, {P}Camera;->start(Landroid/app/Activity;Landroid/webkit/WebChromeClient$FileChooserParams;)Z

    move-result v0

    if-nez v0, :goto_0

"""

SHOT = f"""    const/16 v2, 0x1006

    if-ne p1, v2, :not_a_shot

    iget-object v4, p0, {P}WebActivity;->picking:Landroid/webkit/ValueCallback;

    iput-object v0, p0, {P}WebActivity;->picking:Landroid/webkit/ValueCallback;

    invoke-static {{p0, p2}}, {P}Camera;->result(Landroid/app/Activity;I)[Landroid/net/Uri;

    move-result-object v2

    if-eqz v4, :goto_0

    invoke-interface {{v4, v2}}, Landroid/webkit/ValueCallback;->onReceiveValue(Ljava/lang/Object;)V

    goto :goto_0

    :not_a_shot
"""


STRAY = f"""    invoke-static {{p0, p1}}, {P}OneApp;->stray(Landroid/app/Activity;Landroid/os/Bundle;)Z

    move-result v0

    if-eqz v0, :not_stray

    return-void

    :not_stray
"""
HERE = f"""    invoke-static {{p0}}, {P}OneApp;->here(Landroid/app/Activity;)V

"""
OUT = f"""    invoke-virtual {{p0, v0}}, {P}WebActivity;->moveTaskToBack(Z)Z
"""
OUT2 = f"""    invoke-virtual {{v0, v1}}, {P}WebActivity;->moveTaskToBack(Z)Z
"""
START = f"""    const/high16 v0, 0x10000000

    invoke-virtual {{v2, v0}}, Landroid/content/Intent;->addFlags(I)Landroid/content/Intent;

    .line 274
    :try_start_0
    invoke-virtual {{p0, v2}}, {P}WebActivity;->startActivity(Landroid/content/Intent;)V
"""
GO = f"""    :try_start_0
    iget-object v0, p0, {P}WebActivity;->web:Landroid/webkit/WebView;

    invoke-static {{p0, v0, v2}}, {P}OneApp;->go({P}WebActivity;Landroid/webkit/WebView;Landroid/content/Intent;)V
"""

PHONE = f"""    new-instance v0, {P}Phone;

    invoke-direct {{v0, p0}}, {P}Phone;-><init>({P}WebActivity;)V

    const-string v1, "SuitesPhone"

    invoke-virtual {{p1, v0, v1}}, Landroid/webkit/WebView;->addJavascriptInterface(Ljava/lang/Object;Ljava/lang/String;)V

"""


def swap(text, old, new, what):
    if text.count(old) != 1:
        sys.exit(f"{what}: not where it was ({text.count(old)} times)")
    return text.replace(old, new)


def method(text, start):
    i = text.index(start)
    return i, text.index(".end method", i)


def put_before(text, start, mark, new):
    """Insert new before the line that has mark, inside the method whose first line contains start."""
    i, j = method(text, start)
    body = text[i:j]
    if body.count(mark) != 1:
        sys.exit(f"{start}: expected {mark!r} once, found it {body.count(mark)} times")
    k = body.rindex("\n", 0, body.index(mark)) + 1
    return text[:i] + body[:k] + new + body[k:] + text[j:]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", type=Path, help="the folder with LocalServer.smali and WebActivity.smali")
    d = ap.parse_args().folder

    f = d / "LocalServer.smali"
    t = f.read_text(encoding="utf-8")
    if ":not_inbox" not in t:
        t = put_before(t, ".method private route(", 'const-string v1, "/api/backup/ping"', INBOX)
    if ":not_keep" not in t:
        t = put_before(t, ".method private route(", 'const-string v1, "/api/backup/ping"', KEEP)
    f.write_text(t, encoding="utf-8")

    f = d / "SuitesApp.smali"
    t = f.read_text(encoding="utf-8")
    if "BackupFolder;->open" not in t:
        if t.count(MIRROR) != 1:
            sys.exit("SuitesApp.server(): the store is not made where it was")
        f.write_text(t.replace(MIRROR, FOLDER), encoding="utf-8")

    f = d / "WebActivity$Chrome.smali"
    t = f.read_text(encoding="utf-8")
    if "Camera;->start" not in t:
        sig = ".method public onShowFileChooser("
        t = put_before(t, sig, "new-instance v0, Landroid/content/Intent;", SHOOT)
        i, j = method(t, sig)
        body = t[i:j]
        old = '    const-string v1, "*/*"\n'
        if body.count(old) != 1:
            sys.exit("onShowFileChooser: the type is not where it was")
        body = body.replace(old, f"    invoke-static {{p3}}, {P}Camera;->type(Landroid/webkit/WebChromeClient$FileChooserParams;)Ljava/lang/String;\n\n    move-result-object v1\n")
        t = t[:i] + body + t[j:]
        f.write_text(t, encoding="utf-8")

    f = d / "WebActivity.smali"
    t = f.read_text(encoding="utf-8")
    if ":not_a_shot" not in t:
        t = put_before(t, ".method protected onActivityResult(", "const/16 v2, 0x1005", SHOT)
    if "BackupFolder;->ask" not in t:
        t = put_before(t, ".method protected onCreate(", 'const-string v0, "look"', ASK)
    if "OneApp;->" not in t:
        t = put_before(t, ".method protected onCreate(", "BackupFolder;->ask", STRAY)
        t = put_before(t, ".method protected onResume(", "return-void", HERE)
        t = swap(t, OUT, f"    invoke-static {{p0}}, {P}OneApp;->back({P}WebActivity;)V\n", "WebActivity.onBackPressed()")
        t = swap(t, START, GO, "WebActivity.route()")
        g = d / "WebActivity$2.smali"
        g.write_text(swap(g.read_text(encoding="utf-8"), OUT2, f"    invoke-static {{v0}}, {P}OneApp;->back({P}WebActivity;)V\n", "Back, after the page's answer"), encoding="utf-8")
    if "Phone;->" not in t:
        t = put_before(t, ".method private configure(", f"new-instance v0, {P}Bridge;", PHONE)
    f.write_text(t, encoding="utf-8")
    print("hooks in place")


if __name__ == "__main__":
    main()
