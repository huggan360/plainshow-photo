#pragma once
#include <QtCore>
#include <atomic>
#include <memory>

// Finds a subject, the sky or an object in a picture, and how far away
// everything is, on this computer.
// Models are downloaded once, when first needed, and checked before use.
class Segmenter : public QObject {
public:
  static constexpr int SIZE = 1024; // pictures come in and masks go out as SIZE x SIZE
  struct Job {
    QString kind;            // subject, background, sky, object, depth, scene, surface or clean
    QPointF point;           // for objects, 0 to 1
    int way = 0;             // counts up when the person asks for another answer
    QByteArray picture;      // RGBA, SIZE x SIZE, stretched to the square; the whole photo to denoise
    QSize size{SIZE, SIZE};
    std::function<void(double, QString)> progress;
    std::function<void(QByteArray mask, QString error)> done; // one byte a pixel, two for depth; 512 bytes for a scene, RGBA for clean
    std::shared_ptr<std::atomic_bool> stop = std::make_shared<std::atomic_bool>(false);
  };
  Segmenter(QString models, QObject *parent = nullptr);
  ~Segmenter() override;
  void run(Job job); // callbacks arrive on the caller's thread

private:
  struct Models;
  QThread thread;
  QObject *worker;
  std::shared_ptr<Models> models;
};
