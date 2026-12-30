#pragma once
#include <QtCore>

// The photos the window has open, and their edits. The page only ever sees
// ids of files the person opened; it cannot ask for any other path.
class Library {
public:
  explicit Library(QString data) : edits(data + "/edits") { QDir().mkpath(edits); }

  static bool photo(const QString &name) {
    static const QSet<QString> kinds = {"jpg", "jpeg", "png", "webp", "avif", "gif", "bmp", "3fr", "arw", "cr2", "cr3", "crw", "dcr", "dng", "erf", "fff", "iiq", "k25", "kdc", "mef", "mos", "mrw", "nef", "nrw", "orf", "pef", "raf", "raw", "rw2", "rwl", "sr2", "srf", "srw", "x3f"};
    return kinds.contains(QFileInfo(name).suffix().toLower());
  }
  // One file opens its whole folder, like a picture viewer. Several files open
  // just those. Returns the id to show first.
  QString open(const QStringList &paths) {
    QStringList found;
    QString first;
    for (const auto &path : paths) {
      QFileInfo info(path);
      if (info.isDir()) here = info.absoluteFilePath(), found += folder(info.absoluteFilePath());
      else if (info.isFile() && photo(path)) {
        if (first.isEmpty()) first = info.absoluteFilePath();
        found += info.absoluteFilePath();
      }
    }
    if (found.size() == 1 && !first.isEmpty()) found = folder(QFileInfo(first).absolutePath());
    if (found.isEmpty()) return {};
    found.removeDuplicates();
    files.clear();
    order.clear();
    here = QFileInfo(first.isEmpty() ? found.first() : first).absolutePath();
    for (const auto &path : found) add(path);
    return id(first.isEmpty() ? found.first() : first);
  }
  // The file panel. It starts at a few places and can only go into folders it
  // was shown, by id; hidden folders and other files are left out.
  QJsonArray places(const QString &last) {
    QJsonArray out;
    QStringList had;
    auto add = [&](const QString &path, const QString &name, const QString &icon, bool open = false) {
      if (path.isEmpty() || had.contains(path) || !QFileInfo(path).isDir()) return;
      had += path;
      shown[id(path)] = path;
      out += QJsonObject{{"id", id(path)}, {"name", name.isEmpty() ? QDir(path).dirName() : name}, {"kind", "folder"}, {"icon", icon}, {"open", open}};
    };
    add(here.isEmpty() ? last : here, {}, "bx-folder-open", true);
    add(QStandardPaths::writableLocation(QStandardPaths::PicturesLocation), {}, "bx-images");
    add(QStandardPaths::writableLocation(QStandardPaths::DownloadLocation), {}, "bx-download");
    add(QDir::homePath(), {}, "bx-home-alt");
    for (const auto &disk : QStorageInfo::mountedVolumes()) {
      const auto root = disk.rootPath();
#ifdef Q_OS_WIN
      if (disk.isReady()) add(root, root, "bx-hdd");
#else
      if (disk.isReady() && (root.startsWith("/run/media/") || root.startsWith("/media/"))) add(root, disk.displayName(), "bx-usb");
#endif
    }
    return out;
  }
  QJsonArray inside(const QString &folderId) {
    QJsonArray out;
    const auto path = shown.value(folderId);
    if (path.isEmpty()) return out;
    auto folders = QDir(path).entryInfoList(QDir::Dirs | QDir::NoDotAndDotDot | QDir::Readable);
    QCollator natural;
    natural.setNumericMode(true);
    std::sort(folders.begin(), folders.end(), [&](const QFileInfo &a, const QFileInfo &b) { return natural.compare(a.fileName(), b.fileName()) < 0; });
    for (const auto &info : folders) {
      shown[id(info.absoluteFilePath())] = info.absoluteFilePath();
      out += QJsonObject{{"id", id(info.absoluteFilePath())}, {"name", info.fileName()}, {"kind", "folder"}};
    }
    for (const auto &file : folder(path)) {
      shown[id(file)] = file;
      out += QJsonObject{{"id", id(file)}, {"name", QFileInfo(file).fileName()}, {"kind", "photo"}};
    }
    return out;
  }
  QString folder() const { return here; }
  // Opens something from the file panel, or puts it beside what is open.
  QString choose(const QString &chosen, bool beside) {
    const auto path = shown.value(chosen);
    if (path.isEmpty()) return {};
    if (!beside || files.isEmpty()) { // the panel stays where it is
      const auto stay = here;
      const auto first = open({path});
      if (!stay.isEmpty()) here = stay;
      return first;
    }
    const auto found = QFileInfo(path).isDir() ? folder(path) : QStringList{path};
    for (const auto &file : found) add(file);
    return found.isEmpty() ? QString() : id(found.first());
  }
  static QString id(const QString &path) { return QCryptographicHash::hash(path.toUtf8(), QCryptographicHash::Sha256).toHex().left(24); }
  // Small copies of photos, so a folder shows at once the next time. They can
  // always be made again: the ones not used for longest go when there are many.
  struct Shelf {
    QString folder;
    qint64 most = 300 << 20;
    QString place(const QString &key) const { return folder + "/" + QCryptographicHash::hash(key.toUtf8(), QCryptographicHash::Sha256).toHex().left(32) + ".jpg"; }
    QByteArray get(const QString &key) const {
      QFile file(place(key));
      if (!file.exists() || !file.open(QIODevice::ReadWrite)) return {};
      file.setFileTime(QDateTime::currentDateTime(), QFileDevice::FileModificationTime); // used now
      return file.readAll();
    }
    void put(const QString &key, const QByteArray &jpeg) const {
      if (jpeg.startsWith("\xff\xd8") && QDir().mkpath(folder)) write(place(key), jpeg);
    }
    // Oldest first, until a tenth of the room is free again.
    void tidy() const {
      auto all = QDir(folder).entryInfoList({"*.jpg"}, QDir::Files, QDir::Time);
      qint64 sum = 0;
      for (const auto &info : all) sum += info.size();
      if (sum <= most) return;
      while (!all.isEmpty() && sum > most * 9 / 10) sum -= all.last().size(), QFile::remove(all.takeLast().absoluteFilePath());
    }
  };
  static QString version(const QFileInfo &info) { return QString::number(info.lastModified().toMSecsSinceEpoch(), 36) + "-" + QString::number(info.size(), 36); }
  QString path(const QString &id) const { return files.value(id); }
  void add(const QString &path) {
    auto key = id(path);
    if (!files.contains(key)) order += key;
    files[key] = path;
  }
  QJsonArray list() const {
    QJsonArray out;
    QMimeDatabase types;
    for (const auto &key : order) {
      QFileInfo info(files[key]);
      if (!info.isFile()) continue;
      static const QMap<QString, QString> web = {{"jpg", "image/jpeg"}, {"jpeg", "image/jpeg"}, {"png", "image/png"}, {"webp", "image/webp"}, {"avif", "image/avif"}, {"gif", "image/gif"}, {"bmp", "image/bmp"}};
      out += QJsonObject{{"id", key}, {"name", info.fileName()}, {"mime", web.value(info.suffix().toLower(), "image/x-dcraw")}, {"version", version(info)}};
    }
    return out;
  }
  // Edits follow the photo's content, so a moved or renamed file keeps them.
  QByteArray edit(const QString &id) const {
    QFile file(editFile(id));
    return file.open(QIODevice::ReadOnly) ? file.readAll() : QByteArray("null");
  }
  QByteArray mask(const QString &id, const QString &part) const {
    QFile file(maskFile(id, part));
    return file.open(QIODevice::ReadOnly) ? file.readAll() : QByteArray();
  }
  bool saveMask(const QString &id, const QString &part, const QByteArray &png) const {
    auto name = maskFile(id, part);
    return !name.isEmpty() && (png.startsWith("\x89PNG") || png.startsWith("\xff\xd8\xff")) && QDir().mkpath(QFileInfo(name).path()) && write(name, png);
  }
  bool saveEdit(const QString &id, const QByteArray &json) const {
    auto name = editFile(id);
    auto recipe = QJsonDocument::fromJson(json).object();
    if (name.isEmpty() || !recipe.contains("settings")) return false;
    if (recipe["settings"].toObject().isEmpty() && recipe["masks"].toObject().isEmpty()) {
      QDir(name.chopped(5) + "-masks").removeRecursively();
      return !QFile::exists(name) || QFile::remove(name);
    }
    return write(name, json);
  }
  QByteArray presets() const {
    QFile file(QFileInfo(edits).path() + "/presets.json");
    return file.open(QIODevice::ReadOnly) ? file.readAll() : QByteArray("[]");
  }
  bool savePresets(const QByteArray &json) const { return QJsonDocument::fromJson(json).isArray() && write(QFileInfo(edits).path() + "/presets.json", json); }
  bool replace(const QString &id, const QByteArray &data) const {
    auto target = path(id);
    if (target.isEmpty() || data.isEmpty()) return false;
    // Write first, so a full disk never costs the original.
    auto temporary = target + ".plainshow-new";
    if (!write(temporary, data)) return false;
    if (!QFile::moveToTrash(target)) { QFile::remove(temporary); return false; }
    return QFile::rename(temporary, target);
  }
  static bool write(const QString &path, const QByteArray &data) {
    QSaveFile file(path);
    return file.open(QIODevice::WriteOnly) && file.write(data) == data.size() && file.commit();
  }

private:
  QString edits;
  QMap<QString, QString> files, shown;
  QString here;
  QStringList order;
  static QStringList folder(const QString &path) {
    QStringList out;
    for (const auto &info : QDir(path).entryInfoList(QDir::Files | QDir::Readable))
      if (photo(info.fileName())) out += info.absoluteFilePath();
    QCollator natural;
    natural.setNumericMode(true);
    std::sort(out.begin(), out.end(), [&](const QString &a, const QString &b) { return natural.compare(a, b) < 0; });
    return out;
  }
  QString maskFile(const QString &id, const QString &part) const {
    static const QRegularExpression safe("^[0-9a-z-]{1,40}$");
    auto name = editFile(id);
    return name.isEmpty() || !safe.match(part).hasMatch() ? QString() : name.chopped(5) + "-masks/" + part + ".png";
  }
  QString editFile(const QString &id) const {
    QFile file(path(id));
    if (path(id).isEmpty() || !file.open(QIODevice::ReadOnly)) return {};
    QCryptographicHash hash(QCryptographicHash::Sha256);
    hash.addData(QByteArray::number(file.size()));
    hash.addData(file.read(256 * 1024));
    if (file.size() > 512 * 1024 && file.seek(file.size() - 256 * 1024)) hash.addData(file.read(256 * 1024));
    return edits + "/" + hash.result().toHex() + ".json";
  }
};
