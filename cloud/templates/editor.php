<?php
/** @var array $_ */
$base = \OC::$WEBROOT . '/apps/plainshow';
$v = $_['version'];
$nonce = \OC::$server->get(\OC\Security\CSP\ContentSecurityPolicyNonceManager::class)->getNonce();
?><!doctype html>
<html lang="<?php p($_['lang']); ?>" data-theme="dark"<?php print_unescaped(\PlainShow\Kit\Theme::attributes()); ?>>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="color-scheme" content="dark light">
    <meta name="theme-color" content="#151515">
    <title>PlainShow Photo</title>
    <link rel="icon" href="<?php p($base); ?>/ui/brand/favicon.ico" sizes="any">
    <link rel="stylesheet" href="<?php p($base); ?>/ui/css/boxicons.css?v=<?php p($v); ?>">
    <link rel="stylesheet" href="<?php p($base); ?>/ui/css/plainshow.css?v=<?php p($v); ?>">
    <link rel="stylesheet" href="<?php p($_['js']); ?>/editor.css?v=<?php p($v); ?>">
    <script nonce="<?php p($nonce); ?>">try { var t = localStorage.getItem('plainshow-theme'); if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); } catch (e) {}</script>
</head>
<body class="ps">
<div id="app"></div>
<script type="application/json" id="photo-boot"><?php print_unescaped(json_encode($_['boot'], JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES)); ?></script>
<script nonce="<?php p($nonce); ?>" type="module" src="<?php p($_['js']); ?>/editor.js?v=<?php p($v); ?>"></script>
</body>
</html>
