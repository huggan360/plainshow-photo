// Drives a page through steps (JS files separated by a line of ----) and saves a picture after each.
#include <QtWebEngineCore>
#include <QtWebEngineWidgets>
#include <QtWidgets>
#include <memory>
struct Page : QWebEnginePage {
  using QWebEnginePage::QWebEnginePage;
  void javaScriptConsoleMessage(JavaScriptConsoleMessageLevel level, const QString &text, int line, const QString &) override {
    if (level == ErrorMessageLevel || text.startsWith("STEP")) printf("%s%s\n", level == ErrorMessageLevel ? "JS ERROR " : "", qPrintable(text)), fflush(stdout);
  }
};
// Serves the page's folder at app://test/, where workers and WASM are allowed as in the real program.
struct Files : QWebEngineUrlSchemeHandler {
  QDir root;
  void requestStarted(QWebEngineUrlRequestJob *job) override {
    auto path = QDir::cleanPath(root.absoluteFilePath(job->requestUrl().path().mid(1)));
    if (!path.startsWith(root.absolutePath() + "/")) return job->fail(QWebEngineUrlRequestJob::RequestDenied);
    if (job->requestMethod() == "POST") {
      // The body arrives in pieces; X-Size says when it is complete.
      auto body = job->requestBody();
      const auto size = job->requestHeaders().value("X-Size").toLongLong();
      auto data = std::make_shared<QByteArray>();
      if (!body || size <= 0 || !body->open(QIODevice::ReadOnly)) return job->fail(QWebEngineUrlRequestJob::RequestFailed);
      // Qt loads the next piece on each read and does not signal it: keep asking.
      auto timer = new QTimer(job);
      QObject::connect(timer, &QTimer::timeout, job, [=] {
        for (;;) {
          auto piece = body->read(1 << 20);
          if (piece.isEmpty()) break;
          *data += piece;
        }
        if (data->size() < size) return;
        timer->stop();
        QFile file(path);
        const bool saved = data->size() == size && file.open(QIODevice::WriteOnly) && file.write(*data) == size;
        auto answer = new QBuffer(job);
        answer->setData(saved ? "saved" : "failed");
        job->reply("text/plain", answer);
      });
      timer->start(1);
      return;
    }
    auto file = new QFile(path, job);
    if (!file->open(QIODevice::ReadOnly)) return job->fail(QWebEngineUrlRequestJob::UrlNotFound);
    const QMap<QString, QByteArray> types = {{"html", "text/html"}, {"js", "text/javascript"}, {"mjs", "text/javascript"}, {"wasm", "application/wasm"}, {"css", "text/css"}};
    job->reply(types.value(QFileInfo(path).suffix(), "application/octet-stream"), file);
  }
};
int main(int argc, char **argv) {
  QWebEngineUrlScheme scheme("app");
  scheme.setSyntax(QWebEngineUrlScheme::Syntax::Host);
  scheme.setFlags(QWebEngineUrlScheme::SecureScheme | QWebEngineUrlScheme::CorsEnabled | QWebEngineUrlScheme::FetchApiAllowed);
  QWebEngineUrlScheme::registerScheme(scheme);
  QApplication app(argc, argv);
  QWebEngineProfile profile;
  Files files;
  QFileInfo target(app.arguments().at(1));
  files.root = target.absoluteDir();
  profile.installUrlSchemeHandler("app", &files);
  QWebEngineView view;
  Page page(&profile);
  view.setPage(&page);
  view.resize(1440, 900);
  view.show();
  QFile script(app.arguments().at(2));
  if (!script.open(QIODevice::ReadOnly)) return 2;
  const auto steps = QString::fromUtf8(script.readAll()).split("\n----\n");
  const QString out = app.arguments().at(3);
  int at = 0;
  QTimer poll;
  std::function<void()> next = [&] {
    if (at >= steps.size()) return app.exit(0);
    page.runJavaScript("window.stepDone=0;(async()=>{" + steps[at] + "})().then(t=>console.log('STEP '+(t??'')),e=>console.log('STEP FAIL '+e.message)).finally(()=>window.stepDone=1);0");
    poll.start(100);
  };
  QObject::connect(&poll, &QTimer::timeout, [&] {
    page.runJavaScript("window.stepDone", [&](const QVariant &done) {
      if (!done.toBool() || !poll.isActive()) return;
      poll.stop();
      QTimer::singleShot(250, [&] { view.grab().save(QString("%1-%2.png").arg(out).arg(at + 1)); ++at; next(); });
    });
  });
  bool started = false;
  QObject::connect(&page, &QWebEnginePage::loadFinished, [&] { if (!started) { started = true; next(); } });
  QTimer::singleShot(55000, &app, [&] { printf("Out of time at step %d\n", at + 1); app.exit(3); });
  page.load(QUrl("app://test/" + target.fileName()));
  return app.exec();
}
