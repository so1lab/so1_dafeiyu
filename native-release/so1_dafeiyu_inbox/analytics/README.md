# 投喂页面统计

「投喂大肥鱼」每次创建新窗口并成功显示页面后发出一次空正文 POST。重复打开还在运行的窗口只会切回前台。发送超时、断网或服务端拒绝时跳过这一次。

服务端按北京时间保存每日打开数，周数从周一到周日累加。数据库只有日期和次数。窗口无需用户编号、安装编号或其他用于区分访客的标识。

## 部署

服务端使用 Python 标准库。Ubuntu 上将 `feed_counter.py` 放入 `/opt/so1-feed-counter/`，把 `so1-feed-counter.service` 放入 `/etc/systemd/system/`，然后执行下列命令。

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now so1-feed-counter
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18762/health
```

由 HTTPS 反向代理对外暴露 `POST /v1/events/feed-open`，转发至 `127.0.0.1:18762`。为此路由关闭代理访问日志。健康检查和报表在服务器本机使用，数据库无需对外开放。

### 使用公网 IP 和 TCP 8088

本项目的统计服务通过 Nginx 在 TCP 8088 接收 HTTPS。Nginx 使用专用的根证书签发该公网 IP 的证书。桌宠只在请求此统计地址时读取附带的公钥证书，仍会检查 TLS 证书链和服务器 IP。根证书私钥留在服务器，桌宠安装包只包含公钥证书，也无需安装系统级证书。

部署可用 [Nginx 配置](nginx-8088.conf)和 [systemd 服务](so1-feed-https.service)。把发行版的 Nginx 二进制放到 `/opt/so1-feed-counter/nginx`，放置配置与证书脚本，并在 `/etc/so1-feed-counter/https.env` 设置 `SO1_FEED_HOST=公网IPv4`。运行 `systemctl start so1-feed-certificate.service` 生成证书后，启用 `so1-feed-https.service` 和 `so1-feed-certificate.timer`。计时器每周检查到期时间，到期前更新服务器证书。发行版发布 Nginx 安全更新后，同步更新专用二进制。

如果已有 HTTPS 反向代理，只需添加事件路由。使用 TCP 443 独立部署时可参考 [Caddyfile 示例](Caddyfile.example)。

外部 HTTPS 验证通过后，在 `component/feed-count-endpoint.json` 填完整事件地址。使用自有根证书时，把公开证书放到组件目录并填写 `caFile`。重新运行桌宠组件安装器并重启 DSH。开发调试可通过本机环境变量 `SO1_FEED_COUNT_URL` 指定使用系统信任证书的测试地址。

## 查看报表

```sh
sudo python3 /opt/so1-feed-counter/feed_counter.py report
```

报表提供今日、本周、最近 14 天和最近 8 周的次数。当天和本周带有 `partial: true`。次数反映服务端成功收到的请求。离线打开不会补报，也不会按人数或安装数去重。
