// Drives a web page as several signed-in browsers at once, each with its own connection that can be cut:
// browse steps.js picture-prefix address name=user:password[:WxH]...
// Steps are parted by lines of ----; the first line of each says who: "pc", "pc offline", "phone online".
#include <QtWebEngineCore>
#include <QtWebEngineWidgets>
#include <QtWidgets>
struct Line : QWebEngineUrlRequestInterceptor {
  bool off = false;
  void interceptRequest(QWebEngineUrlRequestInfo &info) override {
    if (!info.requestUrl().scheme().startsWith("http")) return;
    if (off) info.block(true);
  }
};
struct Page : QWebEnginePage {
  using QWebEnginePage::QWebEnginePage;
  std::function<void(QString)> said;
  void javaScriptConsoleMessage(JavaScriptConsoleMessageLevel level, const QString &text, int line, const QString &source) override {
    if (text.startsWith("STEP:")) return said(text.mid(5));
    if (level == ErrorMessageLevel && !text.contains("ERR_BLOCKED")) fprintf(stderr, "JS %s:%d %s\n", qPrintable(source.section('/', -1)), line, qPrintable(text.left(400)));
  }
  bool javaScriptConfirm(const QUrl &, const QString &) override { return true; }
};
int main(int argc, char **argv) {
  QApplication app(argc, argv);
  const auto args = app.arguments();
  struct Browser { QWebEngineProfile *profile; Line *line; Page *page; QWebEngineView *view; };
  QMap<QString, Browser> all;
  // Side by side in one window: a covered window would be paused.
  QWidget window;
  auto row = new QHBoxLayout(&window);
  row->setContentsMargins(0, 0, 0, 0);
  int there = 0;
  std::function<void()> next;
  for (const auto &who : args.mid(4)) {
    auto parts = who.section('=', 1).split(':');
    Browser b{new QWebEngineProfile(&app), new Line, nullptr, new QWebEngineView};
    b.profile->setUrlRequestInterceptor(b.line);
    b.page = new Page(b.profile, b.view);
    b.view->setPage(b.page);
    auto size = parts.value(2, "1300x820").split('x');
    b.view->setFixedSize(size[0].toInt(), size[1].toInt());
    row->addWidget(b.view);
    // testlogin.php exists only in the throwaway Cloud: real ones sign in through PlainShow Login.
    QUrl url = QUrl(args[3]).resolved(QUrl("/testlogin.php"));
    url.setQuery(QUrlQuery{{"u", parts[0]}, {"p", parts[1]}, {"to", args[3]}});
    QObject::connect(b.page, &QWebEnginePage::loadFinished, [&, once = std::make_shared<bool>(false), page = b.page](bool) {
      if (page->url().path().contains("testlogin") || std::exchange(*once, true)) return;
      if (++there == args.size() - 4) QTimer::singleShot(500, [&] { next(); });
    });
    b.page->load(url);
    all[who.section('=', 0, 0)] = b;
  }
  window.show();
  QFile file(args[1]);
  if (!file.open(QIODevice::ReadOnly)) return 2;
  auto steps = QString::fromUtf8(file.readAll()).split("\n----\n");
  int at = 0;
  next = [&] {
    if (at >= steps.size()) return app.exit(0);
    auto who = steps[at].section('\n', 0, 0).simplified().split(' ');
    auto &b = all[who[0]];
    if (b.page->isLoading()) return QTimer::singleShot(100, [&] { next(); });
    if (who.value(1) == "offline") b.line->off = true;
    if (who.value(1) == "online") b.line->off = false;
    b.page->said = [&, who, view = b.view](QString text) {
      printf("%s %s\n", qPrintable(who[0]), qPrintable(text));
      fflush(stdout);
      if (text.startsWith("FAIL")) { view->grab().save(args[2] + "-fail.png"); return app.exit(1); }
      const auto name = QString("%1-%2.png").arg(args[2]).arg(++at);
      QTimer::singleShot(400, [=, &next] { view->grab().save(name); next(); });
    };
    // Steps may load another page: what they wait for continues there.
    b.page->runJavaScript("(async()=>{const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),q=(s)=>document.querySelector(s),qa=(s)=>[...document.querySelectorAll(s)],text=(s,x)=>qa(s).find(e=>e.textContent.trim()===x),until=async(what,test,ms=15000)=>{const end=performance.now()+ms;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(performance.now()>end)throw Error('waited for '+what+(q('.pe-error')?' ['+q('.pe-error').textContent+']':''));await wait(50)}};" + steps[at].section('\n', 1) + "\n})().then(r=>console.log('STEP:ok '+r),e=>console.log('STEP:FAIL '+e.message))");
  };
  QTimer::singleShot(65000, &app, [&] { fprintf(stderr, "Out of time at step %d\n", at + 1); app.exit(3); });
  return app.exec();
}
