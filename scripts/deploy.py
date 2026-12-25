#!/usr/bin/env python3
"""每日健身打卡 · 华为云部署脚本（123.249.108.2）

前置：
  - 已执行 `VITE_BASE=/fit/ npm run build` 生成 web/dist
  - 环境变量 SSH_PASSWORD（root 密码）或 SSH_KEY（私钥路径）已就绪
说明：
  - 线上 8787=主站 peigexing、8788=/wodi/、8789=/zhaocha/、8790=/gold/、8791=/news/，fitness 用 8792
用法：
  python scripts/deploy.py            # 全量部署（上传 + 依赖 + systemd + Nginx + 验证）
  python scripts/deploy.py inspect    # 只看远端现状
  python scripts/deploy.py nginx      # 只配置并重载 Nginx
"""
import os
import re
import sys
import tarfile
import time

import paramiko

HOST = "123.249.108.2"
PORT = 22
USER = "root"
APP_PORT = 8792
APP = "/opt/fitness"
STAMP = time.strftime("%Y%m%d-%H%M%S")
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TMP_TAR = os.path.join(os.environ.get("TEMP", "/tmp"), f"fitness-upload-{STAMP}.tar.gz")
REMOTE_TAR = f"/tmp/fitness-upload-{STAMP}.tar.gz"

NGINX_BLOCK = f"""
    # ===== 每日健身打卡 /fit/（fitness：前端静态 + /fit/api 全部由 :{APP_PORT} 托管）=====
    location = /fit {{
        return 301 /fit/;
    }}
    location /fit/ {{
        proxy_pass http://127.0.0.1:{APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }}
    # ===== /fit/ end =====
"""


def connect():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    key_path = os.environ.get("SSH_KEY", "").strip()
    kwargs = dict(hostname=HOST, port=PORT, username=USER, timeout=25, banner_timeout=25, auth_timeout=25, allow_agent=False, look_for_keys=False)
    if key_path:
        kwargs["key_filename"] = key_path
    else:
        pw = os.environ.get("SSH_PASSWORD", "")
        if not pw:
            print("ERROR: 请设置环境变量 SSH_PASSWORD 或 SSH_KEY", file=sys.stderr)
            sys.exit(2)
        kwargs["password"] = pw
    client.connect(**kwargs)
    return client


def run(client, cmd, timeout=240, check=True):
    _, out, err = client.exec_command(cmd, timeout=timeout)
    o = out.read().decode("utf-8", "replace")
    e = err.read().decode("utf-8", "replace")
    code = out.channel.recv_exit_status()
    if o.strip():
        print(o.rstrip())
    if e.strip():
        print("ERR:", e.rstrip(), file=sys.stderr)
    if check and code != 0:
        raise RuntimeError(f"remote command failed ({code}): {cmd[:80]}")
    return code


def build_tar():
    if not os.path.isdir(os.path.join(ROOT, "web", "dist")):
        raise SystemExit("缺少 web/dist，请先执行 VITE_BASE=/fit/ npm run build")
    with tarfile.open(TMP_TAR, "w:gz") as tar:
        for rel in ["package.json", "package-lock.json"]:
            p = os.path.join(ROOT, rel)
            if os.path.exists(p):
                tar.add(p, arcname=rel)
        for base in ["server/package.json", "server/src", "web/package.json", "web/dist"]:
            tar.add(os.path.join(ROOT, base), arcname=base)
    print(f"打包完成 {TMP_TAR} ({os.path.getsize(TMP_TAR) // 1024} KB)")


def inspect(client):
    run(client, "hostname; node -v; systemctl is-active peigexing nginx 2>&1; ls -d /opt/peigexing /opt/shared-auth 2>&1; ss -lntp | grep -E ':87[0-9][0-9] ' || true")
    run(client, "grep -n 'listen 443\\|location = /fit\\|location /fit/' /etc/nginx/sites-available/peigexing || true")


def local_env_value(key):
    """读取本地 fitness/.env 里的某个值（如 FIT_ADMIN_TOKEN），随部署写入线上 .env"""
    env_path = os.path.join(ROOT, ".env")
    if not os.path.exists(env_path):
        return ""
    try:
        for line in open(env_path, encoding="utf-8"):
            m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
            if m and m.group(1) == key:
                return m.group(2).strip()
    except OSError:
        pass
    return ""


def deploy(client):
    build_tar()
    sftp = client.open_sftp()
    sftp.put(TMP_TAR, REMOTE_TAR)
    sftp.close()
    print("上传完成", REMOTE_TAR)

    admin_token = local_env_value("FIT_ADMIN_TOKEN")
    script = f"""
set -e
APP={APP}
BK=/tmp/fitness-backup-{STAMP}
mkdir -p "$BK"
if [ -d "$APP" ]; then cp -a "$APP" "$BK/fitness" || true; fi
mkdir -p "$APP"
tar xzf {REMOTE_TAR} -C "$APP"

# .env：复用主站 /opt/peigexing/.env 里的 MySQL 与内网验票密钥，只追加 fitness 自己的端口与验票地址
python3 - <<'PY'
import re
keys = ["MYSQL_HOST","MYSQL_PORT","MYSQL_USER","MYSQL_PASSWORD","MYSQL_DATABASE","MYSQL_POOL_LIMIT","AUTH_INTERNAL_SECRET","AMAP_WEB_SERVICE_KEY"]
vals = {{}}
try:
    for line in open("/opt/peigexing/.env", encoding="utf-8"):
        m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
        if m and m.group(1) in keys:
            vals[m.group(1)] = line.strip()
except FileNotFoundError:
    pass
out = ["# 由 deploy.py 自动生成：与主站共用 MySQL peigexing 库", "PORT={APP_PORT}",
       "AUTH_VERIFY_URL=http://127.0.0.1:8787/api/auth/verify"]
for k in keys:
    if k in vals:
        out.append(vals[k])
if "MYSQL_DATABASE" not in vals:
    out.append("MYSQL_DATABASE=peigexing")
admin_token = "{admin_token}"
if admin_token:
    out.append("FIT_ADMIN_TOKEN=" + admin_token)
else:
    # 本地 .env 没配 FIT_ADMIN_TOKEN 时，保留线上已有口令，避免部署后被清空
    try:
        for line in open("/opt/fitness/.env", encoding="utf-8"):
            if line.strip().startswith("FIT_ADMIN_TOKEN="):
                out.append(line.strip())
    except FileNotFoundError:
        pass
open("/opt/fitness/.env", "w", encoding="utf-8").write("\\n".join(out) + "\\n")
print("env keys:", [x.split("=")[0] for x in out if "=" in x and not x.startswith("#")])
PY

cd "$APP"
npm install --omit=dev --no-audit --no-fund
echo "auth-kit link: $(readlink -f node_modules/@peigexing/auth-kit || echo missing)"

NODE_BIN=$(command -v node)
cat > /etc/systemd/system/fitness.service <<UNIT
[Unit]
Description=Fitness Check-in (fit) service
After=network.target mysql.service

[Service]
Type=simple
WorkingDirectory={APP}/server
ExecStart=$NODE_BIN src/index.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable fitness >/dev/null 2>&1 || true
systemctl restart fitness
sleep 3
echo "fitness.service: $(systemctl is-active fitness)"
curl -s -m 8 http://127.0.0.1:{APP_PORT}/fit/api/health || true
echo
echo "backup=$BK"
"""
    run(client, "bash -s <<'EOS'\n" + script + "\nEOS", timeout=480)
    os.remove(TMP_TAR)


def config_nginx(client):
    """在 443 server 块的 location / 之前插入 /fit/ 反代（幂等，自动备份）"""
    py = f"""
import glob, os, re, shutil, sys
block = {NGINX_BLOCK!r}
targets = []
for p in ["/etc/nginx/sites-enabled/peigexing"] + glob.glob("/etc/nginx/conf.d/*.conf"):
    if os.path.isfile(p):
        real = os.path.realpath(p)
        txt = open(real, encoding="utf-8", errors="ignore").read()
        if "listen 443" in txt and real not in targets:
            targets.append(real)
if not targets:
    print("no nginx 443 conf found")
    sys.exit(1)
for real in targets:
    txt = open(real, encoding="utf-8").read()
    if "location /fit/" in txt:
        print("already configured:", real)
        continue
    i443 = txt.find("listen 443")
    m = re.search(r"location\\s+/\\s*\\{{", txt[i443:])
    if not m:
        print("cannot locate 'location / {{' after listen 443 in", real)
        sys.exit(1)
    pos = i443 + m.start()
    shutil.copy2(real, "/tmp/fitness-backup-{STAMP}-" + os.path.basename(real))
    new = txt[:pos] + block.strip("\\n") + "\\n\\n" + txt[pos:]
    open(real, "w", encoding="utf-8").write(new)
    print("inserted /fit/ block into", real)
"""
    run(client, "python3 - <<'PYEOF'\n" + py + "\nPYEOF")
    run(client, "nginx -t && systemctl reload nginx && echo 'nginx reloaded'")
    run(
        client,
        "curl -s -o /dev/null -w 'local https /fit/ -> %{{http_code}}\\n' -k https://127.0.0.1/fit/; "
        f"curl -s -m 8 -k https://127.0.0.1/fit/api/health; echo; "
        "curl -s -m 8 -k -o /dev/null -w 'main site /api/health -> %{{http_code}}\\n' https://127.0.0.1/api/health",
    )


def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "deploy"
    client = connect()
    try:
        if action == "inspect":
            inspect(client)
        elif action == "deploy":
            inspect(client)
            deploy(client)
            config_nginx(client)
        elif action == "nginx":
            config_nginx(client)
        else:
            raise SystemExit(f"未知操作: {action}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
