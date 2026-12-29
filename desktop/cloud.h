#pragma once
#include "vault.h"
#include <QtGui>
#include <QtNetwork>

// The connection to PlainShow Cloud. Signing in is approved in the browser
// (Nextcloud's login flow); the app password it gives stays in the system's
// keyring and never reaches the page.
class Cloud : public QObject {
public:
  using Answer = std::function<void(int status, QByteArray type, QByteArray body)>;
  bool testing = false; // keeps the keyring and the person's browser out of tests
  std::function<void()> changed;

  explicit Cloud(QObject *parent) : QObject(parent) {
    server = QUrl(settings.value("cloud/server").toString());
    user = settings.value("cloud/user").toString();
    poll.setInterval(2000);
    connect(&poll, &QTimer::timeout, this, [this] { ask(); });
  }
  void start() {
    if (testing) {
      auto test = qEnvironmentVariable("PLAINSHOW_TEST_CLOUD").split(' ');
      if (test.size() == 3) server = QUrl(test[0]), user = test[1], password = test[2];
      return;
    }
    if (user.isEmpty()) return;
    vault(Operation::Read, key(), {}, [this](bool ok, QString secret) {
      if (ok) password = secret;
      else problem = "The keyring is locked. Unlock it, then sign in again.";
      if (changed) changed();
    });
  }
  QJsonObject state() const {
    return {{"server", server.toString()}, {"user", user}, {"signedIn", !password.isEmpty()}, {"waiting", poll.isActive()}, {"problem", problem}};
  }

  void signIn(QString address) {
    stop();
    address = address.trimmed();
    if (!address.contains("://")) address = "https://" + address;
    QUrl url(address);
    url.setPath({});
    url.setQuery(QString());
    url.setFragment({});
    url.setUserInfo({});
    const bool local = url.host() == "localhost" || url.host() == "127.0.0.1";
    if (url.host().isEmpty() || (url.scheme() != "https" && !(local && url.scheme() == "http"))) return fail("Enter your Cloud's address, such as cloud.example.com.");
    wanted = url;
    deadline = QDeadlineTimer(10 * 60 * 1000);
    auto reply = net.post(request(wanted.toString() + "/index.php/login/v2"), QByteArray());
    connect(reply, &QNetworkReply::finished, this, [this, reply, url] {
      reply->deleteLater();
      if (url != wanted) return;
      auto answer = QJsonDocument::fromJson(reply->readAll()).object();
      auto info = answer["poll"].toObject();
      const QUrl login(answer["login"].toString());
      endpoint = QUrl(info["endpoint"].toString());
      token = info["token"].toString().toUtf8();
      if (token.isEmpty() || !same(login) || !same(endpoint)) return fail("PlainShow Cloud did not answer at that address.");
      if (testing) fprintf(stderr, "LOGIN %s\n", qPrintable(login.toString()));
      else if (!QDesktopServices::openUrl(login)) return fail("Your browser could not be opened.");
      poll.start();
      if (changed) changed();
    });
  }
  void stop() {
    poll.stop();
    token.clear();
    wanted.clear();
    problem.clear();
  }
  void signOut() {
    stop();
    if (!password.isEmpty()) { // the password stops working in Cloud too
      auto r = request(server.toString() + "/ocs/v2.php/core/apppassword");
      sign(r);
      auto reply = net.deleteResource(r);
      connect(reply, &QNetworkReply::finished, reply, &QObject::deleteLater);
    }
    if (!testing) vault(Operation::Remove, key(), {}, [](bool, QString) {});
    password.clear();
    user.clear();
    settings.remove("cloud/user");
    if (changed) changed();
  }

  // status 0: no connection. Only PlainShow's own addresses can be asked for.
  void send(const QByteArray &method, const QString &path, const QByteArray &body, const QByteArray &type, Answer answer) {
    static const QStringList open = {"/index.php/apps/plainshow_photo/api/", "/index.php/apps/plainshow/api/web/", "/index.php/core/preview?"};
    const bool allowed = std::any_of(open.begin(), open.end(), [&](auto &prefix) { return path.startsWith(prefix); }) && !path.contains("..") && !QUrl::fromPercentEncoding(path.section('?', 0, 0).toUtf8()).contains("..");
    if (!allowed || !QList<QByteArray>{"GET", "PUT", "POST"}.contains(method)) return answer(403, {}, {});
    if (password.isEmpty()) return answer(401, {}, {});
    QUrl url(server.toString() + path, QUrl::StrictMode);
    if (!same(url, server)) return answer(403, {}, {});
    auto r = request(url);
    sign(r);
    r.setHeader(QNetworkRequest::ContentTypeHeader, type);
    auto reply = net.sendCustomRequest(r, method, body);
    connect(reply, &QNetworkReply::finished, this, [reply, answer] {
      reply->deleteLater();
      const int status = reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
      // A transfer cut short has a status too, but not a whole answer.
      const bool broken = reply->error() != QNetworkReply::NoError && status < 300;
      answer(broken ? 0 : status, reply->header(QNetworkRequest::ContentTypeHeader).toByteArray(), reply->readAll());
    });
  }

private:
  QNetworkAccessManager net;
  QSettings settings;
  QTimer poll;
  QDeadlineTimer deadline;
  QUrl server, wanted, endpoint;
  QByteArray token;
  QString user, password, problem;

  QString key() const { return "photo:" + user + "@" + server.authority(); }
  static bool same(const QUrl &a, const QUrl &b) { return a.isValid() && a.scheme() == b.scheme() && a.host() == b.host() && a.port(443) == b.port(443) && a.userInfo().isEmpty(); }
  bool same(const QUrl &url) const { return same(url, wanted); }
  void fail(const QString &text) {
    stop();
    problem = text;
    if (changed) changed();
  }
  static QNetworkRequest request(const QUrl &url) {
    QNetworkRequest r(url);
    r.setTransferTimeout(30000);
    r.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    r.setAttribute(QNetworkRequest::CookieLoadControlAttribute, QNetworkRequest::Manual);
    r.setAttribute(QNetworkRequest::CookieSaveControlAttribute, QNetworkRequest::Manual);
    r.setHeader(QNetworkRequest::UserAgentHeader, "PlainShow Photo/" APP_VERSION);
    r.setRawHeader("OCS-APIRequest", "true");
    return r;
  }
  void sign(QNetworkRequest &r) const { r.setRawHeader("Authorization", "Basic " + (user + ":" + password).toUtf8().toBase64()); }
  void ask() {
    if (deadline.hasExpired()) return fail("Signing in took too long. Try again.");
    auto r = request(endpoint);
    r.setHeader(QNetworkRequest::ContentTypeHeader, "application/x-www-form-urlencoded");
    auto reply = net.post(r, "token=" + token.toPercentEncoding());
    connect(reply, &QNetworkReply::finished, this, [this, reply, asked = token] {
      reply->deleteLater();
      if (asked != token || token.isEmpty() || reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 200) return; // not approved yet
      auto answer = QJsonDocument::fromJson(reply->readAll()).object();
      auto secret = answer["appPassword"].toString(), name = answer["loginName"].toString();
      if (!same(QUrl(answer["server"].toString())) || secret.isEmpty() || name.isEmpty()) return fail("Signing in did not work. Try again.");
      server = wanted;
      user = name;
      auto done = [this, secret](bool ok, QString) {
        if (!ok) return fail("The keyring is locked. Unlock it, then sign in again.");
        password = secret;
        settings.setValue("cloud/server", server.toString());
        settings.setValue("cloud/user", user);
        stop();
        if (changed) changed();
      };
      poll.stop();
      if (testing) done(true, {});
      else vault(Operation::Write, key(), secret, done);
    });
  }
};
