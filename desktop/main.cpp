#include "cloud.h"
#include "library.h"
#include "segment.h"
#include <QtNetwork>
#include <QtWebEngineCore>
#include <QtWebEngineWidgets>
#include <QtWidgets>
#include <memory>

using Done = std::function<void(QByteArray type, QByteArray data, int status)>;

// app://photo/ serves the interface from the program and /api/ from the library.
struct Server : QWebEngineUrlSchemeHandler {
  std::function<bool(QStringList path, QWebEngineUrlRequestJob *job)> get;
  std::function<void(QStringList path, QByteArray body, Done done)> post;
  static void reply(QWebEngineUrlRequestJob *job, const QByteArray &type, const QByteArray &data, int status = 200) {
    // Answers from this scheme are always 200; the page reads the real one here.
    if (status != 200) job->setAdditionalResponseHeaders({{"X-Status", QByteArray::number(status)}});
    auto buffer = new QBuffer(job);
    buffer->setData(data);
    job->reply(type, buffer);
  }
  static void finish(QWebEngineUrlRequestJob *job, const QByteArray &type, const QByteArray &data, int status) {
    if (status == 0) job->fail(QWebEngineUrlRequestJob::RequestFailed); // no connection
    else reply(job, type, data, status);
  }
  void requestStarted(QWebEngineUrlRequestJob *job) override {
    auto parts = job->requestUrl().path(QUrl::FullyEncoded).split('/', Qt::SkipEmptyParts);
    for (auto &part : parts) part = QUrl::fromPercentEncoding(part.toUtf8());
    if (job->initiator().isValid() && job->initiator().scheme() != "app") return job->fail(QWebEngineUrlRequestJob::RequestDenied);
    if (parts.value(0) != "api") {
      auto name = parts.isEmpty() ? QString("index.html") : parts.join('/');
      auto file = new QFile(":/app/" + name, job);
      static const QMap<QString, QByteArray> types = {{"html", "text/html"}, {"js", "text/javascript"}, {"mjs", "text/javascript"}, {"css", "text/css"}, {"wasm", "application/wasm"}};
      if (!file->open(QIODevice::ReadOnly)) return job->fail(QWebEngineUrlRequestJob::UrlNotFound);
      return job->reply(types.value(QFileInfo(name).suffix(), "application/octet-stream"), file);
    }
    parts.removeFirst();
    if (job->requestMethod() != "GET") return job->fail(QWebEngineUrlRequestJob::RequestDenied);
    // put/<token>/<path>: the body comes as a download named after the token.
    // Bodies of requests stall when they are large, and crash Qt when cut off.
    if (parts.value(0) == "put" && parts.size() > 2) {
      auto &wait = waiting[parts[1]];
      wait.job = job;
      wait.path = parts.mid(2);
      return ready(parts[1]);
    }
    // Small bodies, such as edits, fit in a header.
    if (auto body = job->requestHeaders().value("X-Body"); !body.isEmpty()) {
      post(parts, QByteArray::fromBase64(body), [job = QPointer(job)](QByteArray type, QByteArray answer, int status) { if (job) finish(job, type, answer, status); });
      return;
    }
    // got/<token>: answers once that download has arrived, so the next may start.
    if (parts.value(0) == "got" && parts.size() == 2) {
      auto &wait = waiting[parts[1]];
      if (wait.file.isEmpty()) wait.got = job;
      else reply(job, "application/json", "{}");
      return;
    }
    if (!get(parts, job)) job->fail(QWebEngineUrlRequestJob::UrlNotFound);
  }
  struct Waiting { QPointer<QWebEngineUrlRequestJob> job, got; QStringList path; QString file; bool failed = false; };
  QMap<QString, Waiting> waiting;
  QTemporaryDir inbox;
  void download(QWebEngineDownloadRequest *item) {
    static const QRegularExpression token("^[0-9a-f-]{36}$");
    const auto name = item->suggestedFileName();
    if (item->url().scheme() != "blob" || !token.match(name).hasMatch() || !inbox.isValid()) return item->cancel();
    item->setDownloadDirectory(inbox.path());
    item->setDownloadFileName(name);
    QObject::connect(item, &QWebEngineDownloadRequest::isFinishedChanged, this, [=, this] {
      if (!item->isFinished()) return;
      auto &wait = waiting[name];
      wait.file = inbox.filePath(name);
      wait.failed = item->state() != QWebEngineDownloadRequest::DownloadCompleted;
      item->deleteLater();
      if (wait.got) reply(wait.got, "application/json", "{}");
      ready(name);
    });
    item->accept();
  }
  void ready(const QString &name) {
    auto wait = waiting[name];
    if (wait.path.isEmpty() || wait.file.isEmpty()) return;
    waiting.remove(name);
    QFile file(wait.file);
    QByteArray body;
    if (!wait.failed && file.open(QIODevice::ReadOnly)) body = file.readAll();
    file.close();
    file.remove();
    if (body.isEmpty()) { if (wait.job) wait.job->fail(QWebEngineUrlRequestJob::RequestFailed); return; }
    // The answer may come later; by then the page may have let go of the request.
    post(wait.path, body, [job = wait.job](QByteArray type, QByteArray answer, int status) { if (job) finish(job, type, answer, status); });
  }
};
struct Page : QWebEnginePage {
  using QWebEnginePage::QWebEnginePage;
  bool acceptNavigationRequest(const QUrl &url, NavigationType, bool) override { return url.scheme() == "app" || url.scheme() == "blob"; }
  void javaScriptConsoleMessage(JavaScriptConsoleMessageLevel level, const QString &text, int, const QString &) override {
    if (level == ErrorMessageLevel || text.startsWith("STEP")) fprintf(stderr, "%s\n", qPrintable(text));
  }
};
struct Window : QWebEngineView {
  std::function<void(QStringList)> dropped;
  void dragEnterEvent(QDragEnterEvent *event) override { if (event->mimeData()->hasUrls()) event->acceptProposedAction(); }
  void dragMoveEvent(QDragMoveEvent *event) override { event->acceptProposedAction(); }
  void dropEvent(QDropEvent *event) override {
    QStringList paths;
    for (const auto &url : event->mimeData()->urls()) if (url.isLocalFile()) paths += url.toLocalFile();
    event->acceptProposedAction();
    dropped(paths);
  }
};
// Opens pictures from every folder on this computer with PlainShow Photo. Returns what went wrong.
static QString becomeViewer() {
#ifdef Q_OS_WIN
  // Windows lets only the person choose, on its own page.
  return QDesktopServices::openUrl(QUrl("ms-settings:defaultapps")) ? QString() : "The settings of this computer could not be opened.";
#else
  if (QStandardPaths::locate(QStandardPaths::ApplicationsLocation, "plainshow-photo.desktop").isEmpty()) return "Install PlainShow Photo first, then try again.";
  return QProcess::execute("xdg-mime", QStringList{"default", "plainshow-photo.desktop", "image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/bmp", "image/x-dcraw", "image/x-adobe-dng", "image/x-canon-cr2", "image/x-canon-cr3", "image/x-canon-crw", "image/x-fuji-raf", "image/x-nikon-nef", "image/x-nikon-nrw", "image/x-olympus-orf", "image/x-panasonic-rw2", "image/x-pentax-pef", "image/x-sony-arw", "image/x-sony-sr2", "image/x-sony-srf"}) == 0 ? QString() : "This computer did not accept the change.";
#endif
}
#ifdef Q_OS_WIN
// Lets PlainShow Desktop find the program, and Windows list it for pictures.
static void introduce() {
  const auto program = QDir::toNativeSeparators(QCoreApplication::applicationFilePath()), run = "\"" + program + "\" \"%1\"";
  QSettings(QSettings::NativeFormat, QSettings::UserScope, "PlainShow", "PlainShow Photo").setValue("program", program);
  QSettings classes("HKEY_CURRENT_USER\\Software\\Classes", QSettings::NativeFormat);
  classes.setValue("plainshow-photo/.", "PlainShow Photo");
  classes.setValue("plainshow-photo/URL Protocol", "");
  classes.setValue("plainshow-photo/shell/open/command/.", run);
  classes.setValue("PlainShowPhoto.Picture/shell/open/command/.", run);
  QSettings about("HKEY_CURRENT_USER\\Software\\PlainShow\\PlainShow Photo\\Capabilities", QSettings::NativeFormat);
  about.setValue("ApplicationName", "PlainShow Photo");
  about.setValue("ApplicationDescription", "View and edit photos, RAW included");
  for (auto kind : {"jpg", "jpeg", "png", "webp", "avif", "gif", "bmp", "arw", "cr2", "cr3", "dng", "nef", "orf", "pef", "raf", "rw2", "srw"}) about.setValue(QString("FileAssociations/.") + kind, "PlainShowPhoto.Picture");
  QSettings("HKEY_CURRENT_USER\\Software\\RegisteredApplications", QSettings::NativeFormat).setValue("PlainShow Photo", "Software\\PlainShow\\PlainShow Photo\\Capabilities");
}
#endif
static QByteArray json(const QJsonObject &object) { return QJsonDocument(object).toJson(QJsonDocument::Compact); }

int main(int argc, char **argv) {
  QWebEngineUrlScheme scheme("app");
  scheme.setSyntax(QWebEngineUrlScheme::Syntax::Host);
  scheme.setFlags(QWebEngineUrlScheme::SecureScheme | QWebEngineUrlScheme::CorsEnabled | QWebEngineUrlScheme::FetchApiAllowed);
  QWebEngineUrlScheme::registerScheme(scheme);
  // Where there are two graphics cards, the photo is drawn by the fast one.
  if (const auto flags = qgetenv("QTWEBENGINE_CHROMIUM_FLAGS"); !flags.contains("_performance_gpu")) qputenv("QTWEBENGINE_CHROMIUM_FLAGS", (flags + " --force_high_performance_gpu").trimmed());
  QApplication app(argc, argv);
  app.setOrganizationName("PlainShow");
  app.setApplicationName("PlainShow Photo");
  app.setApplicationVersion(APP_VERSION);
  app.setDesktopFileName("plainshow-photo");
  app.setWindowIcon(QIcon(":/assets/icon.png"));
  auto paths = app.arguments().mid(1);
  QString drive; // --drive steps.js pictures: used by the tests
  if (int at = paths.indexOf("--drive"); at >= 0 && at + 2 < paths.size()) {
    drive = paths[at + 1] + "\n" + paths[at + 2];
    paths.remove(at, 3);
  }
  // plainshow-photo:cloud?photo=5&album=2&photos=5,6,7 comes from PlainShow Desktop's pen.
  auto linked = [](QStringList &list) {
    QString query;
    for (const auto &item : QStringList(list)) if (item.startsWith("plainshow-photo:")) list.removeAll(item), query = QUrl(item).query();
    // Any page can offer such a link, so only ids and a server's address pass.
    static const QRegularExpression ids("^[0-9]+(,[0-9]+)*$");
    QUrlQuery in(query), out;
    for (auto key : {"photo", "album", "photos"}) if (auto value = in.queryItemValue(key); ids.match(value).hasMatch()) out.addQueryItem(key, value);
    if (QUrl url(in.queryItemValue("server", QUrl::FullyDecoded)); !url.host().isEmpty() && url.userInfo().isEmpty() && (url.scheme() == "https" || url.scheme() == "http")) out.addQueryItem("server", QString::fromLatin1(QUrl::toPercentEncoding(url.adjusted(QUrl::RemoveQuery | QUrl::RemoveFragment | QUrl::StripTrailingSlash).toString(QUrl::FullyEncoded))));
    return out.toString(QUrl::FullyEncoded);
  };
  const auto link = QStringList(paths).filter(QRegularExpression("^plainshow-photo:"));
  paths.removeIf([](const QString &path) { return path.startsWith("plainshow-photo:"); });
  for (auto &path : paths) if (auto url = QUrl(path); url.isLocalFile()) path = url.toLocalFile(); else path = QFileInfo(path).absoluteFilePath();
  const auto data = QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation);
  QDir().mkpath(data);

  // A second start hands its files to the window that is already open.
  const auto name = "PlainShowPhoto-" + QCryptographicHash::hash(data.toUtf8(), QCryptographicHash::Sha256).toHex().left(16);
  QLockFile lock(data + "/photo.lock");
  if (!lock.tryLock(50)) {
    QLocalSocket other;
    other.connectToServer(name);
    if (!other.waitForConnected(1000)) return 1;
    other.write((paths + link).join('\n').toUtf8() + '\0');
    other.waitForBytesWritten(1000);
    return 0;
  }
  QLocalServer server;
  server.setSocketOptions(QLocalServer::UserAccessOption);
  QLocalServer::removeServer(name);
  server.listen(name);

  Library library(data);
  QSettings settings;
  auto start = library.open(paths);
  QWebEngineProfile profile("photo");
  Server files;
  Window window;
  auto page = new Page(&profile, &window);
  // `look`: a picture opened from outside, to look at rather than edit.
  auto show = [&](QStringList wanted, bool look = false) {
    if (auto query = linked(wanted); !query.isEmpty()) page->runJavaScript("(function go(){window.openCloud?window.openCloud(" + QString::fromUtf8(QJsonDocument(QJsonArray{query}).toJson(QJsonDocument::Compact)) + "[0]):setTimeout(go,30)})()");
    if (auto first = library.open(wanted); !first.isEmpty()) window.page()->runJavaScript("window.openPhotos?.('" + first + "'," + (look ? "true)" : "false)"));
    if (window.isMinimized()) window.showNormal();
    window.raise();
    window.activateWindow();
  };
#ifdef Q_OS_WIN
  if (drive.isEmpty()) introduce();
#endif
  Cloud cloud(&window);
  cloud.testing = !drive.isEmpty();
  cloud.changed = [&] { page->runJavaScript("window.cloudChanged?.(" + QString::fromUtf8(json(cloud.state())) + ")"); };
  cloud.start();
  const Library::Shelf shelf{(drive.isEmpty() ? QStandardPaths::writableLocation(QStandardPaths::CacheLocation) : data) + "/thumbnails"};
  QThreadPool copies;
  copies.setMaxThreadCount(std::clamp(QThread::idealThreadCount() / 2, 1, 4));
  copies.start([shelf] { shelf.tidy(); });
  files.get = [&](QStringList path, QWebEngineUrlRequestJob *job) {
    const auto what = path.value(0), id = path.value(1);
    if (what == "account") return Server::reply(job, "application/json", json(cloud.state())), true;
    if (what == "cloud" && path.size() == 3) { // cloud/<method>/<path with query>
      cloud.send(id.toUtf8(), path[2], {}, "application/json", [job = QPointer(job)](int status, QByteArray type, QByteArray body) { if (job) Server::finish(job, type, body, status); });
      return true;
    }
    if (what == "places") return Server::reply(job, "application/json", QJsonDocument(library.places(settings.value("folder").toString())).toJson(QJsonDocument::Compact)), true;
    if (what == "folder") return Server::reply(job, "application/json", QJsonDocument(library.inside(id)).toJson(QJsonDocument::Compact)), true;
    if (what == "choose") return Server::reply(job, "application/json", json({{"id", library.choose(id, path.value(2) == "beside")}})), true;
    if (what == "photos") return Server::reply(job, "application/json", QJsonDocument(library.list()).toJson(QJsonDocument::Compact)), true;
    if (what == "presets") return Server::reply(job, "application/json", library.presets()), true;
    if (what == "edit") return Server::reply(job, "application/json", library.edit(id)), true;
    if (what == "mask") return Server::reply(job, "image/png", library.mask(id, path.value(2))), true;
    if (what == "setup") {
      auto lang = settings.value("lang", QLocale::system().name().left(2)).toString();
      QFile words(":/lang/" + lang + ".json");
      return Server::reply(job, "application/json", json({{"lang", words.exists() ? lang : "en"}, {"theme", settings.value("theme", "dark").toString()}, {"accent", settings.value("accent", "orange").toString()}, {"version", APP_VERSION}, {"own", settings.contains("lang")}, {"words", words.open(QIODevice::ReadOnly) ? QJsonDocument::fromJson(words.readAll()).object() : QJsonObject()}})), true;
    }
    if (what == "small") { // small/<id>: a small copy, or nothing when only the page can read the photo
      const auto path = library.path(id);
      if (path.isEmpty()) return false;
      copies.start([path, shelf, job = QPointer(job), &window] {
        const auto key = path + "|" + Library::version(QFileInfo(path));
        auto jpeg = shelf.get(key);
        if (jpeg.isEmpty()) {
          QImageReader reader(path);
          reader.setAutoTransform(true);
          static const QSet<QString> plain = {"jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"};
          if (plain.contains(QFileInfo(path).suffix().toLower()) && reader.canRead()) {
            const auto size = reader.size();
            if (size.isValid()) reader.setScaledSize(size.scaled(480, 480, Qt::KeepAspectRatio).boundedTo(size));
            auto image = reader.read();
            QBuffer out(&jpeg);
            out.open(QIODevice::WriteOnly);
            if (!image.isNull()) {
              // Clear parts are white here, as in the file dialogs of most programs.
              QImage flat(image.size(), QImage::Format_RGB32);
              flat.fill(Qt::white);
              QPainter(&flat).drawImage(0, 0, image);
              flat.save(&out, "JPEG", 84);
              shelf.put(key, jpeg);
            }
          }
        }
        QMetaObject::invokeMethod(&window, [job, jpeg] { if (job) Server::reply(job, "image/jpeg", jpeg); });
      });
      return true;
    }
    if (what == "file") {
      auto file = new QFile(library.path(id), job);
      if (library.path(id).isEmpty() || !file->open(QIODevice::ReadOnly)) return false;
      return job->reply("application/octet-stream", file), true;
    }
    if (what == "open") { // open or open/folder
      QPointer<QWebEngineUrlRequestJob> waiting(job);
      QTimer::singleShot(0, &window, [&, waiting, whole = id == "folder"] {
        const auto from = settings.value("folder", QStandardPaths::writableLocation(QStandardPaths::PicturesLocation)).toString();
        QStringList chosen;
        if (whole) {
          if (auto folder = QFileDialog::getExistingDirectory(&window, "PlainShow Photo", from); !folder.isEmpty()) { settings.setValue("folder", folder); show({folder}); }
        } else chosen = QFileDialog::getOpenFileNames(&window, "PlainShow Photo", from, "Photos (*.jpg *.jpeg *.png *.webp *.avif *.gif *.bmp *.3fr *.arw *.cr2 *.cr3 *.crw *.dcr *.dng *.erf *.fff *.iiq *.kdc *.mef *.mos *.mrw *.nef *.nrw *.orf *.pef *.raf *.raw *.rw2 *.rwl *.sr2 *.srf *.srw *.x3f)");
        if (!chosen.isEmpty()) { settings.setValue("folder", QFileInfo(chosen.first()).absolutePath()); show(chosen); }
        if (waiting) Server::reply(waiting, "application/json", "{}");
      });
      return true;
    }
    return false;
  };
  Segmenter segmenter(qEnvironmentVariable("PLAINSHOW_MODELS", data + "/models"));
  QMap<QString, std::shared_ptr<std::atomic_bool>> running;
  files.post = [&](QStringList path, QByteArray body, Done done) {
    const auto what = path.value(0), id = path.value(1);
    auto tell = [done](const QJsonObject &object) { done("application/json", json(object), 200); };
    bool ok = false;
    if (what == "stop") {
      if (running.contains(id)) *running[id] = true;
      ok = true;
    }
    if (what == "segment" || what == "denoise") { // segment/<job>/<kind>/<x>/<y>/<way> or denoise/<job>/<width>/<height>
      Segmenter::Job job;
      job.kind = what == "denoise" ? QString("clean") : path.value(2);
      if (what == "denoise") job.size = {path.value(2).toInt(), path.value(3).toInt()};
      job.point = {path.value(3).toDouble(), path.value(4).toDouble()};
      job.way = std::max(0, path.value(5).toInt());
      job.picture = body;
      job.progress = [&, id](double part, QString text) {
        page->runJavaScript("window.segmentProgress?.(" + QString::fromUtf8(QJsonDocument(QJsonArray{id, part, text}).toJson(QJsonDocument::Compact)) + ")");
      };
      job.done = [&, id, tell, done](QByteArray mask, QString error) {
        running.remove(id);
        if (error.isEmpty()) done("application/octet-stream", mask, 200);
        else tell({{"ok", false}, {"message", error}});
      };
      running[id] = job.stop;
      return segmenter.run(job);
    }
    if (what == "cloud" && path.size() == 3) {
      const auto type = body.startsWith('{') ? "application/json" : "application/octet-stream";
      return cloud.send(id.toUtf8(), path[2], body, type, [done](int status, QByteArray type, QByteArray answer) { done(type, answer, status); });
    }
    if (what == "viewer") {
      auto problem = drive.isEmpty() || qEnvironmentVariableIsSet("PLAINSHOW_TEST_VIEWER") ? becomeViewer() : QString();
      return tell({{"ok", problem.isEmpty()}, {"message", problem}});
    }
    if (what == "settings") {
      static const QMap<QString, QStringList> known = {{"theme", {"dark", "light"}}, {"accent", {"orange", "red", "yellow", "teal", "indigo"}}, {"lang", {"en", "sv", "nl"}}};
      const auto wanted = QJsonDocument::fromJson(body).object();
      for (const auto &key : wanted.keys()) {
        if (known.value(key).contains(wanted[key].toString())) settings.setValue(key, wanted[key].toString());
        else if (key == "lang") settings.remove("lang"); // follows the computer
      }
      ok = true;
    }
    if (what == "sign-in") cloud.signIn(QString::fromUtf8(body)), ok = true;
    if (what == "sign-cancel") cloud.stop(), ok = true;
    if (what == "sign-out") cloud.signOut(), ok = true;
    if (what == "download") { // a finished picture of a Cloud photo, saved here
      auto name = QFileInfo(id).fileName();
      auto folder = settings.value("downloads", QStandardPaths::writableLocation(QStandardPaths::PicturesLocation)).toString();
      auto target = drive.isEmpty() ? QFileDialog::getSaveFileName(&window, "PlainShow Photo", folder + "/" + name) : data + "/" + name;
      if (target.isEmpty()) return tell({{"ok", false}, {"message", "Saving was cancelled."}});
      settings.setValue("downloads", QFileInfo(target).absolutePath());
      ok = Library::write(target, body);
    }
    if (what == "presets") ok = library.savePresets(body);
    if (what == "small" && !library.path(id).isEmpty()) shelf.put(library.path(id) + "|" + Library::version(QFileInfo(library.path(id))), body), ok = true;
    if (what == "edit") ok = library.saveEdit(id, body);
    if (what == "mask") ok = library.saveMask(id, path.value(2), body);
    if (what == "save" && !library.path(id).isEmpty()) {
      if (path.value(2) == "replace") ok = library.replace(id, body);
      else if (path.value(2) == "copy") {
        auto suggested = QFileInfo(library.path(id)).absolutePath() + "/" + QFileInfo(path.value(3)).fileName();
        auto target = drive.isEmpty() ? QFileDialog::getSaveFileName(&window, "PlainShow Photo", suggested) : suggested;
        if (target.isEmpty()) return tell({{"ok", false}, {"message", "Saving was cancelled."}});
        // The original is only ever replaced through "Replace original".
        if (QFileInfo(target) == QFileInfo(library.path(id))) return tell({{"ok", false}, {"message", "Choose another name, or use Replace original."}});
        ok = Library::write(target, body);
      }
    }
    return tell({{"ok", ok}});
  };
  profile.installUrlSchemeHandler("app", &files);
  QObject::connect(&profile, &QWebEngineProfile::downloadRequested, &files, [&](QWebEngineDownloadRequest *item) { files.download(item); });
  page->setBackgroundColor(QColor("#151515"));
  window.setPage(page);
  window.setAcceptDrops(true);
  window.dropped = [&](QStringList paths) { show(paths); };
  page->settings()->setAttribute(QWebEngineSettings::FullScreenSupportEnabled, true);
  QObject::connect(page, &QWebEnginePage::fullScreenRequested, &window, [&](QWebEngineFullScreenRequest request) {
    request.accept();
    window.setWindowState(window.windowState().setFlag(Qt::WindowFullScreen, request.toggleOn()));
  });
  QObject::connect(page, &QWebEnginePage::titleChanged, &window, [&](const QString &title) { window.setWindowTitle(title.isEmpty() ? "PlainShow Photo" : title); });
  window.setWindowTitle("PlainShow Photo");
  window.setMinimumSize(760, 520);
  window.resize(1440, 900);
  window.restoreGeometry(settings.value("geometry").toByteArray());
  window.setContextMenuPolicy(Qt::NoContextMenu);
  QObject::connect(&server, &QLocalServer::newConnection, &window, [&] {
    auto peer = server.nextPendingConnection();
    auto text = std::make_shared<QByteArray>();
    QObject::connect(peer, &QLocalSocket::disconnected, peer, &QObject::deleteLater);
    auto read = [=, &show] {
      *text += peer->readAll();
      if (!text->endsWith('\0')) return;
      text->chop(1);
      show(QString::fromUtf8(*text).split('\n', Qt::SkipEmptyParts), true);
    };
    QObject::connect(peer, &QLocalSocket::readyRead, &window, read);
    read();
  });
  QObject::connect(&app, &QApplication::aboutToQuit, &window, [&] {
    settings.setValue("geometry", window.saveGeometry());
    if (!library.folder().isEmpty()) settings.setValue("folder", library.folder());
  });
  page->load(QUrl("app://photo/"));
  if (!start.isEmpty()) QObject::connect(page, &QWebEnginePage::loadFinished, &window, [&, start] { page->runJavaScript("(function go(){window.openPhotos?window.openPhotos('" + start + "'," + (drive.isEmpty() ? "true" : "false") + "):setTimeout(go,30)})()"); }, Qt::SingleShotConnection);
  if (!link.isEmpty()) QObject::connect(page, &QWebEnginePage::loadFinished, &window, [&, link] { show(link); }, Qt::SingleShotConnection);
  window.show();
  if (drive.isEmpty()) return app.exec();

  QFile script(drive.section('\n', 0, 0));
  if (!script.open(QIODevice::ReadOnly)) return 2;
  const auto steps = QString::fromUtf8(script.readAll()).split("\n----\n");
  int at = 0;
  QTimer poll;
  std::function<void()> next = [&] {
    if (at >= steps.size()) return app.exit(0);
    page->runJavaScript("window.stepDone=0;(async()=>{" + steps[at] + "})().then(t=>console.log('STEP '+(t || '')),e=>console.log('STEP FAIL '+e.message)).finally(()=>window.stepDone=1);0");
    poll.start(100);
  };
  QObject::connect(&poll, &QTimer::timeout, [&] {
    page->runJavaScript("window.stepDone", [&](const QVariant &done) {
      if (!done.toBool() || !poll.isActive()) return;
      poll.stop();
      QTimer::singleShot(250, [&] { window.grab().save(QString("%1-%2.png").arg(drive.section('\n', 1)).arg(++at)); next(); });
    });
  });
  QTimer::singleShot(1200, next);
  QTimer::singleShot(55000, [&] { fprintf(stderr, "Out of time at step %d\n", at + 1); app.exit(3); });
  return app.exec();
}
