<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Controller;

use OCP\App\IAppManager;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Util;
use PlainShow\Kit\Lang;

/** The web editor's page. ?photo= opens one photo, ?album= the album's strip. */
class PageController extends Controller {
    public function __construct(
        string $appName,
        IRequest $request,
        private IUserSession $session,
        private IURLGenerator $urls,
        private IAppManager $apps,
    ) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/edit')]
    public function edit(): TemplateResponse {
        $lang = Lang::current();
        $app = __DIR__ . '/../..';
        $words = preg_match('/^[a-z]{2}$/D', $lang) && is_file("$app/js/lang/$lang.json") ? json_decode((string)file_get_contents("$app/js/lang/$lang.json"), true) : [];
        $response = new TemplateResponse($this->appName, 'editor', [
            'lang' => $lang,
            'js' => $this->apps->getAppWebPath($this->appName) . '/js',
            'version' => substr(md5($this->apps->getAppVersion($this->appName) . @filemtime("$app/js/editor.js")), 0, 10),
            'boot' => [
                'webroot' => \OC::$WEBROOT,
                'user' => $this->session->getUser()->getUID(),
                'requestToken' => Util::callRegister(),
                'api' => rtrim($this->urls->linkToRoute('plainshow_photo.page.edit'), '/'),
                'cloud' => rtrim($this->urls->linkToRoute('plainshow.page.index'), '/'),
                'words' => (object)($words ?: []),
            ],
        ], TemplateResponse::RENDER_AS_BLANK);
        $policy = new ContentSecurityPolicy();
        $policy->allowEvalWasm();
        $policy->addAllowedImageDomain('blob:');
        $policy->addAllowedWorkerSrcDomain('\'self\'');
        $policy->addAllowedWorkerSrcDomain('blob:');
        $policy->addAllowedConnectDomain('blob:');
        $response->setContentSecurityPolicy($policy);
        return $response;
    }
}
