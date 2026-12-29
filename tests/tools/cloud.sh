#!/bin/sh
# cloud.sh folder: a throwaway Cloud with this editor, on Arch without root. PHP and MariaDB are
# unpacked into the folder, nothing is installed. Accounts alice and bob; http://127.0.0.1:8099.
# Run it again to start the servers of an existing folder and take over changed code.
set -eu
S=$(mkdir -p "$1" && cd "$1" && pwd); PHOTO=$(cd "$(dirname "$0")/../.." && pwd); CLOUD=$PHOTO/../plainshow-cloud
C=$S/cloud; M=$S/maria; B=https://geo.mirror.pkgbuild.com/extra/os/x86_64
mkdir -p "$C/pkg" "$C/php" "$C/www" "$M/root" "$M/data"
code() { rsync -a --delete "$CLOUD/apps/plainshow/js/" "$C/www/apps/plainshow/js/"; for d in lib src lang appinfo; do rsync -a --delete "$CLOUD/apps/plainshow/$d/" "$C/www/apps/plainshow/$d/"; done
  # Core is not here: the list of people to share with is made up.
  sed -i "s/public function forAccount(string .account): array {/&\n        return ['viewer' => ['id' => 1, 'name' => \$account, 'services' => ['cloud'], 'capabilities' => ['*']], 'people' => [], 'groups' => []];/" "$C/www/apps/plainshow/lib/Service/PlatformDirectory.php"; }
start() {
  "$M/start.sh" > "$M/log" 2>&1 & for i in 1 2 3 4 5 6 7 8 9 10 11 12; do [ -S "$M/s.sock" ] && break; sleep 1; done
}
if [ ! -f "$C/ready" ]; then
  cd "$C/pkg"; curl -sfL "$B/" | grep -o '"[a-zA-Z0-9_+.-]*x86_64.pkg.tar.zst"' | tr -d '"' | sort -u > index.txt
  get() { f=$(grep -E "^$1-[0-9]" index.txt | tail -1); [ -n "$f" ] || return 0; curl -sfL -O "$B/$f"; curl -sfL -O "$B/$f.sig"; pacman-key --verify "$f.sig" "$f" 2>&1 | grep -qi 'good signature' || { echo "bad signature: $f"; exit 1; }; tar --zstd -xf "$f" -C "$2" 2>/dev/null || true; }
  for p in php php-gd argon2 gd libavif; do get $p "$C/php" & done; get mariadb "$M/root" & wait
  { echo "extension_dir=$C/php/usr/lib/php/modules"; for e in curl gd pdo_mysql zip iconv exif intl bcmath gmp sysvsem; do echo "extension=$e"; done; printf 'memory_limit=512M\nupload_max_filesize=200M\npost_max_size=200M\ndate.timezone=Europe/Stockholm\nerror_reporting=E_ALL & ~E_DEPRECATED\ndisplay_errors=0\n'; } > "$C/php.ini"
  printf '#!/bin/sh\nexport LD_LIBRARY_PATH=%s/php/usr/lib\nexec %s/php/usr/bin/php -c %s/php.ini "$@"\n' "$C" "$C" "$C" > "$C/phpx"; chmod +x "$C/phpx"
  for p in libheif libde265 x265 aom dav1d svt-av1 rav1e openjpeg2 openh264 x264 oniguruma; do LD_LIBRARY_PATH=$C/php/usr/lib ldd "$C/php/usr/bin/php" "$C"/php/usr/lib/php/modules/gd.so "$C"/php/usr/lib/libgd.so* | grep -q 'not found' || break; get $p "$C/php"; done
  curl -sfL -o "$C/composer.phar" https://getcomposer.org/download/latest-stable/composer.phar
  [ "$(curl -sfL https://getcomposer.org/download/latest-stable/composer.phar.sha256sum | cut -c1-64)" = "$(sha256sum "$C/composer.phar" | cut -c1-64)" ]
  (cd "$CLOUD" && git archive HEAD) | tar -x -C "$C/www"; code
  (cd "$C/www/apps/plainshow" && COMPOSER_HOME=$C/composer "$C/phpx" "$C/composer.phar" install --no-dev --no-interaction --no-progress 2>&1 | tail -2)
  R=$M/root/usr
  printf '#!/bin/sh\nexec %s/bin/mariadbd --no-defaults --basedir=%s --datadir=%s/data --socket=%s/s.sock --skip-networking --plugin-dir=%s/lib/mysql/plugin --lc-messages-dir=%s/share/mysql --transaction-isolation=READ-COMMITTED --innodb-buffer-pool-size=128M\n' "$R" "$R" "$M" "$M" "$R" "$R" > "$M/start.sh"; chmod +x "$M/start.sh"
  "$R/bin/mariadb-install-db" --no-defaults --basedir="$R" --datadir="$M/data" --auth-root-authentication-method=normal --skip-test-db > "$M/install.log" 2>&1; start
  cat > "$C/sql.php" <<P
<?php \$d = new PDO('mysql:unix_socket=$M/s.sock' . (isset(\$argv[2]) ? ';dbname=cloud' : ''), 'root', ''); foreach (explode(';', \$argv[1]) as \$q) if (trim(\$q)) foreach (\$d->query(\$q)->fetchAll(PDO::FETCH_NUM) as \$r) echo implode('|', \$r), "\n";
P
  "$C/phpx" "$C/sql.php" "create database cloud character set utf8mb4; create user cloud@localhost identified by 'x'; grant all on cloud.* to cloud@localhost"
  cd "$C/www"; rm -f config/apps.config.php; rm -rf custom_apps; mkdir -p custom_apps
  "$C/phpx" occ maintenance:install --database mysql --database-host "localhost:$M/s.sock" --database-name cloud --database-user cloud --database-pass x --admin-user alice --admin-pass Test-only-91-pass --data-dir "$C/data2" | tail -2
  cat > config/apps.config.php <<P
<?php \$CONFIG = ['apps_paths' => [['path' => '$C/www/apps', 'url' => '/apps', 'writable' => false], ['path' => '$C/www/custom_apps', 'url' => '/custom_apps', 'writable' => true]]];
P
  ln -sfn "$PHOTO/cloud" custom_apps/plainshow_photo; "$C/phpx" occ app:enable plainshow plainshow_photo | tail -2; OC_PASS=Test-only-92-pass "$C/phpx" occ user:add --password-from-env bob | tail -1
  cat > testlogin.php <<'P'
<?php // Throwaway copy only: starts a normal session for a test account.
require_once __DIR__ . '/lib/base.php';
$session = \OCP\Server::get(\OC\User\Session::class); $r = \OCP\Server::get(\OCP\IRequest::class);
$u = (string)$_GET['u']; $p = (string)$_GET['p'];
if ($_SERVER['REMOTE_ADDR'] !== '127.0.0.1' || !$session->login($u, $p)) { http_response_code(403); exit('no'); }
$session->createSessionToken($r, $session->getUser()->getUID(), $u, $p);
header('Location: ' . $_GET['to']);
P
  touch "$C/ready"
else
  code; [ -S "$M/s.sock" ] && pgrep -f "datadir=$M/data" > /dev/null || { rm -f "$M/s.sock"; start; }
  (cd "$C/www" && "$C/phpx" occ upgrade | tail -1)
fi
pkill -f 'S 127.0.0.1:8099' || true; sleep .3
cd "$C/www"; PHP_CLI_SERVER_WORKERS=6 setsid "$C/phpx" -S 127.0.0.1:8099 -t "$C/www" > "$C/serve.log" 2>&1 < /dev/null &
sleep 2; curl -s http://127.0.0.1:8099/status.php; echo
