#!/bin/sh
set -eu

host=${1:?public IPv4 is required}
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$host"
store=/etc/so1-feed-counter/tls
umask 077
install -d -m 0700 "$store"
staging=$(mktemp -d "$store/.renew.XXXXXX")
trap 'rm -f -- "$staging/root.key" "$staging/root.crt" "$staging/server.key" "$staging/server.crt" "$staging/server.csr" "$staging/server.ext"; rmdir -- "$staging"' EXIT

if [ ! -e "$store/root.key" ] && [ ! -e "$store/root.crt" ]; then
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 -sha256 \
        -subj "/CN=SO1 Feed Statistics Root" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
        -addext "keyUsage=critical,keyCertSign,cRLSign" -keyout "$staging/root.key" -out "$staging/root.crt"
    mv -- "$staging/root.key" "$store/root.key"
    mv -- "$staging/root.crt" "$store/root.crt"
fi
test -r "$store/root.key" && test -r "$store/root.crt"

if [ -s "$store/server.key" ] && [ -s "$store/server.crt" ] &&
    openssl x509 -in "$store/server.crt" -noout -checkend 2592000 >/dev/null &&
    [ "$(openssl pkey -in "$store/server.key" -pubout)" = "$(openssl x509 -in "$store/server.crt" -pubkey -noout)" ] &&
    openssl verify -CAfile "$store/root.crt" -verify_ip "$host" "$store/server.crt" >/dev/null; then
    exit 0
fi

openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
    -subj "/CN=SO1 Feed Statistics Endpoint" -keyout "$staging/server.key" -out "$staging/server.csr"
cat > "$staging/server.ext" <<EOF
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=IP:$host
EOF
openssl x509 -req -days 365 -sha256 -in "$staging/server.csr" -CA "$store/root.crt" \
    -CAkey "$store/root.key" -set_serial "0x$(openssl rand -hex 16)" -extfile "$staging/server.ext" -out "$staging/server.crt"
openssl verify -CAfile "$store/root.crt" -verify_ip "$host" "$staging/server.crt"
mv -- "$staging/server.key" "$store/server.key"
mv -- "$staging/server.crt" "$store/server.crt"
if systemctl is-active --quiet so1-feed-https.service; then
    systemctl restart so1-feed-https.service
fi
