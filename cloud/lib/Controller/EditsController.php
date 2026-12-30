<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Controller;

use OCA\PlainShowPhoto\Service\Edits;
use OCA\PlainShowPhoto\Service\Pictures;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\StreamResponse;
use OCP\Config\IUserConfig;
use OCP\IPreview;
use OCP\IRequest;
use OCP\IUserSession;
use RuntimeException;
use Throwable;

/**
 * Edits for the web editor and PlainShow Photo. The program signs in with an
 * app password and sends OCS-APIRequest, which passes the CSRF check.
 */
class EditsController extends Controller {
    public function __construct(string $appName, IRequest $request, private IUserSession $session, private Edits $edits, private Pictures $pictures, private IPreview $previews, private IUserConfig $config) {
        parent::__construct($appName, $request);
    }

    private function me(): string {
        return $this->session->getUser()->getUID();
    }

    private function answer(callable $work): Response {
        try {
            $result = $work();
            return $result instanceof Response ? $result : new JSONResponse($result);
        } catch (RuntimeException $error) {
            return new JSONResponse(['message' => $error->getMessage()], Http::STATUS_FORBIDDEN);
        }
    }

    private function body(int $limit): string {
        $body = (string)file_get_contents('php://input', false, null, 0, $limit + 1);
        if ($body === '' || strlen($body) > $limit) {
            throw new RuntimeException('The file is empty or too large.');
        }
        return $body;
    }

    private function picture(?string $content, string $type): Response {
        if ($content === null) {
            return new JSONResponse(['message' => 'Nothing here.'], Http::STATUS_NOT_FOUND);
        }
        $response = new DataDisplayResponse($content, Http::STATUS_OK, ['Content-Type' => $type, 'X-Content-Type-Options' => 'nosniff']);
        // Addresses carry the revision, so a stored copy never goes stale.
        $response->cacheFor(31536000, false, true);
        return $response;
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/edits/{fileId}', requirements: ['fileId' => '\d+'])]
    public function show(int $fileId, int $album = 0): Response {
        return $this->answer(function () use ($fileId, $album) {
            $file = $this->edits->readable($this->me(), $fileId, $album);
            return $this->edits->get($fileId) + ['etag' => $file->getEtag(), 'writable' => $file->isUpdateable() && $album === 0];
        });
    }

    /** 409 with the newest edits when another device saved first. */
    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/edits/{fileId}', requirements: ['fileId' => '\d+'])]
    public function save(int $fileId, string $recipe = '', int $base = 0): Response {
        return $this->answer(function () use ($fileId, $recipe, $base) {
            $this->edits->writable($this->me(), $fileId);
            $revision = $this->edits->save($fileId, $base, $recipe);
            return $revision === null ? new JSONResponse($this->edits->get($fileId), Http::STATUS_CONFLICT) : ['revision' => $revision];
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/folders/{id}', requirements: ['id' => '\d+'])]
    public function folder(int $id): Response {
        return $this->answer(fn () => $this->pictures->folder($this->me(), $id));
    }

    /** Revisions of many photos at once; those this person cannot see are left out. */
    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'POST', url: '/api/states')]
    public function states(array $ids = [], int $album = 0): Response {
        $out = [];
        foreach ($this->edits->states(array_map('intval', array_slice($ids, 0, 5000))) as $id => $state) {
            try {
                $this->edits->readable($this->me(), $id, $album);
                $out[$id] = $state;
            } catch (RuntimeException) {
            }
        }
        return new JSONResponse((object)$out);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/edits/{fileId}/preview', requirements: ['fileId' => '\d+'])]
    public function preview(int $fileId, int $album = 0, bool $small = false): Response {
        return $this->answer(function () use ($fileId, $album, $small) {
            $this->edits->readable($this->me(), $fileId, $album);
            return $this->picture($this->edits->preview($fileId, $small), 'image/jpeg');
        });
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/edits/{fileId}/preview/{revision}', requirements: ['fileId' => '\d+', 'revision' => '\d+'])]
    public function savePreview(int $fileId, int $revision, bool $small = false): Response {
        return $this->answer(function () use ($fileId, $revision, $small) {
            $this->edits->writable($this->me(), $fileId);
            return ['kept' => $this->edits->savePreview($fileId, $revision, $this->body(12 * 1024 * 1024), $small)];
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/edits/{fileId}/masks/{part}', requirements: ['fileId' => '\d+'])]
    public function mask(int $fileId, string $part, int $album = 0): Response {
        return $this->answer(function () use ($fileId, $part, $album) {
            $this->edits->readable($this->me(), $fileId, $album);
            return $this->picture($this->edits->mask($fileId, $part), $part === 'clean' ? 'image/jpeg' : 'image/png');
        });
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/edits/{fileId}/masks/{part}', requirements: ['fileId' => '\d+'])]
    public function saveMask(int $fileId, string $part): Response {
        return $this->answer(function () use ($fileId, $part) {
            $this->edits->writable($this->me(), $fileId);
            $this->edits->saveMask($fileId, $part, $this->body(Edits::MASK_LIMIT));
            return ['ok' => true];
        });
    }

    /** What the editor needs to know about photos: by id, or all of an album. */
    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'POST', url: '/api/photos')]
    public function photos(array $ids = [], int $album = 0): Response {
        return $this->answer(fn () => $this->pictures->describe($this->me(), array_map('intval', $ids), $album));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/photos/{fileId}', requirements: ['fileId' => '\d+'])]
    public function original(int $fileId, int $album = 0): Response {
        return $this->answer(function () use ($fileId, $album) {
            $file = $this->edits->readable($this->me(), $fileId, $album);
            $response = new StreamResponse($file->fopen('rb'));
            $response->addHeader('Content-Type', 'application/octet-stream');
            $response->addHeader('Content-Length', (string)$file->getSize());
            $response->addHeader('X-Content-Type-Options', 'nosniff');
            $response->cacheFor(31536000, false, true);
            return $response;
        });
    }

    /** A small copy without edits, for the filmstrip. Cloud makes and keeps these for its own gallery anyway. */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/photos/{fileId}/small', requirements: ['fileId' => '\d+'])]
    public function small(int $fileId, int $album = 0): Response {
        return $this->answer(function () use ($fileId, $album) {
            $file = $this->edits->readable($this->me(), $fileId, $album);
            try {
                $picture = $this->previews->getPreview($file, 512, 512);
                return $this->picture($picture->getContent(), $picture->getMimeType());
            } catch (Throwable) {
                return $this->picture(null, ''); // the editor then makes its own
            }
        });
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/photos/{fileId}', requirements: ['fileId' => '\d+'])]
    public function replace(int $fileId): Response {
        return $this->answer(function () use ($fileId) {
            $this->pictures->replace($this->edits->writable($this->me(), $fileId), (int)$this->request->getHeader('Content-Length'));
            return ['ok' => true];
        });
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/photos/{fileId}/copy', requirements: ['fileId' => '\d+'])]
    public function copy(int $fileId, string $name = ''): Response {
        return $this->answer(function () use ($fileId, $name) {
            $file = $this->pictures->copy($this->edits->writable($this->me(), $fileId), $name, (int)$this->request->getHeader('Content-Length'));
            return ['id' => (string)$file->getId(), 'name' => $file->getName()];
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/api/presets')]
    public function presets(): JSONResponse {
        return new JSONResponse(json_decode($this->config->getValueString($this->me(), $this->appName, 'presets', '[]', true), true) ?: []);
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/presets')]
    public function savePresets(string $presets = ''): Response {
        return $this->answer(function () use ($presets) {
            $all = strlen($presets) > 1024 * 1024 ? null : json_decode($presets, true);
            if (!is_array($all) || !array_is_list($all) || count($all) > 200) {
                throw new RuntimeException('These presets could not be saved.');
            }
            $this->config->setValueString($this->me(), $this->appName, 'presets', $presets, true);
            return ['ok' => true];
        });
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/api/upload')]
    public function upload(string $name = ''): Response {
        return $this->answer(function () use ($name) {
            $file = $this->pictures->upload($this->me(), $name, (int)$this->request->getHeader('Content-Length'));
            return ['id' => (string)$file->getId(), 'name' => $file->getName()];
        });
    }
}
