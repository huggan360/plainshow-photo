#include "segment.h"
#include <QtGui>
#include <QtNetwork>
#include <algorithm>
#include <cmath>
#include <map>
#include <numeric>
#include <set>
#include <string>
#include <unordered_map>
#include <utility>
#include <onnxruntime_cxx_api.h>
#include <vector>
#ifdef Q_OS_WIN
#define NOMINMAX
#include <windows.h>
#endif

namespace {
constexpr int N = Segmenter::SIZE;
struct File { const char *name, *sha256; qint64 size; const char *address = nullptr; };
// Pinned copies; licences and authors are listed in the repository's README.
const QString SOURCE = "https://huggingface.co/GamutPhoto/gamut-models/resolve/cb221423f2ca851e0ac672e3c0feb3c0598a45aa/";
constexpr File SUBJECT{"birefnet_lite_fp16.onnx", "311cfd8088ee71224ba0687b00dfad1ed28fc05aae0ce64e87965cc3d4b29d6a", 114538787};
// Lighter and less exact, for computers without 9 GB to spare. Apache-2.0, from the rembg project.
constexpr File LIGHT{"isnet-general-use.onnx", "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a", 178648008};
constexpr File SKY{"skyseg.onnx", "ab9c34c64c3d821220a2886a4a06da4642ffa14d5b30e8d5339056a089aa1d39", 175997079};
constexpr File ENCODER{"sam2.1_hiera_tiny_encoder.onnx", "667384d1e686de6828b841ac8a24db0fafa2b3452494225f82eeedac56141230", 109471931};
constexpr File DECODER{"sam2.1_hiera_tiny_decoder.onnx", "c40f5aa7d37b681cd500481a85d44839fd81c93dce1e86271a2c866470d22105", 16519561};
// How far away everything is: Depth Anything V2 Small, Apache-2.0.
constexpr File DEPTH{"depth_anything_v2_small_fp16.onnx", "2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04", 49642442, "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_fp16.onnx"};
// The same, with single hairs and leaves: Depth Anything 3, the large one for single photos. Apache-2.0, by ByteDance; written by ops/depth.py.
constexpr File DEPTH_LARGE{"da3mono_large_fp16.onnx", "164c6a5587273bc4cd658a29fcfccaae88372ea2952285fbac5e9424ed088fb2", 668575883, "https://github.com/huggan360/plainshow-photo/releases/download/models-1/da3mono_large_fp16.onnx"};
// Recognises what a photo is of: the picture half of CLIP ViT-B/32, MIT, by OpenAI.
constexpr File SCENE{"clip_vit_b32_vision_quantized.onnx", "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299", 89117001, "https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/vision_model_quantized.onnx"};
// What each surface is: PP-MobileSeg base, trained on ADE20K. Apache-2.0, by PaddlePaddle.
constexpr File SURFACE{"pp-mobileseg-base.onnx", "7ce5e6dd5ca4496bab5b995dc14b6c5218d48f75c0abbb5c90093473614c033f", 24139151, "https://huggingface.co/srom5/pp-mobileseg-base-ade20k-onnx/resolve/3d2263fef56e6e9ad46292c76df5bde354ff9261/pp-mobileseg-base.onnx"};
// How much the things it knows reflect, 0 to 1, by their number. Flat ones lie on the ground, and shine when wet.
const std::map<int, float> SHINE{{2, 0.f}, {8, .85f}, {14, .3f}, {20, .75f}, {22, .4f}, {27, .95f}, {33, .4f}, {15, .4f}, {10, .35f}, {43, .4f}, {80, .7f}, {83, .65f}, {102, .7f}, {76, .5f}, {103, .5f}, {90, .65f}, {116, .6f}, {130, .8f}, {141, .8f}, {143, .8f}, {89, .8f}, {147, .9f}, {98, .85f}, {135, .7f}, {36, .7f}, {82, .7f}, {87, .5f}, {42, .3f}, {32, .3f}, {38, .35f}, {0, .15f}, {1, .2f}, {25, .15f}, {34, .15f}, {16, .05f}, {4, .05f}, {17, .06f}, {9, .05f}, {12, .08f}, {18, .05f}, {39, .05f}, {57, .04f}};
const std::map<int, float> GROUND{{3, .8f}, {6, .9f}, {11, .88f}, {13, .5f}, {46, .35f}, {52, .75f}, {54, .9f}, {28, .1f}, {29, .1f}, {53, .6f}};
// Water needs no rain to shine.
const std::set<int> WATER{21, 26, 60, 109, 128};
// Takes noise away: NAFNet, width 32, trained on SIDD. MIT, by megvii-research; written by ops/denoise.py.
constexpr File DENOISE{"nafnet_sidd32_fp16.onnx", "7b76b92a035ab4820470878007e8d01e42f78d044f903931a4fa98662e84a6f6", 58801086, "https://github.com/huggan360/plainshow-photo/releases/download/models-1/nafnet_sidd32_fp16.onnx"};
const QString LIGHT_SOURCE = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/";
// What can be used without pushing other programs into swap.
qint64 freeMemory() {
  if (int set = qEnvironmentVariableIntValue("PLAINSHOW_FREE_GB")) return qint64(set) << 30; // for tests
#ifdef Q_OS_WIN
  MEMORYSTATUSEX state;
  state.dwLength = sizeof state;
  return GlobalMemoryStatusEx(&state) ? qint64(state.ullAvailPhys) : 0;
#else
  QFile file("/proc/meminfo");
  if (!file.open(QIODevice::ReadOnly)) return 0;
  for (const auto &line : file.readAll().split('\n')) if (line.startsWith("MemAvailable:")) return line.simplified().split(' ').value(1).toLongLong() * 1024;
  return 0;
#endif
}
struct Stopped {};
struct Problem { QString text; };
using Plane = std::vector<float>;

// The picture at size x size as the three normalised planes these models were trained on.
Plane input(const QByteArray &rgba, int size, bool light = false) {
  QImage image(reinterpret_cast<const uchar *>(rgba.constData()), N, N, N * 4, QImage::Format_RGBX8888);
  auto scaled = size == N ? image : image.scaled(size, size, Qt::IgnoreAspectRatio, Qt::SmoothTransformation).convertToFormat(QImage::Format_RGBX8888);
  const float mean[] = {light ? .5f : .485f, light ? .5f : .456f, light ? .5f : .406f}, spread[] = {light ? 1.f : .229f, light ? 1.f : .224f, light ? 1.f : .225f};
  Plane out(size_t(3) * size * size);
  for (int y = 0; y < size; ++y) {
    auto line = scaled.constScanLine(y);
    for (int x = 0; x < size; ++x)
      for (int c = 0; c < 3; ++c) out[(size_t(c) * size + y) * size + x] = (line[x * 4 + c] / 255.f - mean[c]) / spread[c];
  }
  return out;
}
Plane enlarge(const float *from, int size) {
  Plane out(size_t(N) * N);
  for (int y = 0; y < N; ++y) for (int x = 0; x < N; ++x) {
    float u = std::clamp((x + .5f) * size / N - .5f, 0.f, size - 1.f), v = std::clamp((y + .5f) * size / N - .5f, 0.f, size - 1.f);
    int a = int(u), b = int(v), c = std::min(a + 1, size - 1), d = std::min(b + 1, size - 1);
    u -= a; v -= b;
    out[size_t(y) * N + x] = (from[b * size + a] * (1 - u) + from[b * size + c] * u) * (1 - v) + (from[d * size + a] * (1 - u) + from[d * size + c] * u) * v;
  }
  return out;
}
void soften(Plane &plane) { for (auto &v : plane) v = 1 / (1 + std::exp(-v)); }
Plane average(const Plane &in, int r) {
  Plane half(in.size()), out(in.size());
  for (int pass = 0; pass < 2; ++pass) {
    const auto &a = pass ? half : in; auto &b = pass ? out : half;
    const int step = pass ? N : 1, line = pass ? 1 : N;
    for (int k = 0; k < N; ++k) {
      double sum = 0; int count = 0; const size_t start = size_t(k) * line;
      for (int i = 0; i < r && i < N; ++i) sum += a[start + size_t(i) * step], ++count;
      for (int i = 0; i < N; ++i) {
        if (i + r < N) sum += a[start + size_t(i + r) * step], ++count;
        if (i - r - 1 >= 0) sum -= a[start + size_t(i - r - 1) * step], --count;
        b[start + size_t(i) * step] = float(sum / count);
      }
    }
  }
  return out;
}
// Moves a coarse mask's edge onto the picture's own edges (guided filter).
void follow(Plane &mask, const QByteArray &rgba, int r, bool firm = true) {
  Plane guide(mask.size()), gg(mask.size()), gm(mask.size());
  auto p = reinterpret_cast<const uchar *>(rgba.constData());
  for (size_t i = 0; i < mask.size(); ++i) { guide[i] = (.299f * p[i * 4] + .587f * p[i * 4 + 1] + .114f * p[i * 4 + 2]) / 255; gg[i] = guide[i] * guide[i]; gm[i] = guide[i] * mask[i]; }
  auto mg = average(guide, r), mm = average(mask, r), vg = average(gg, r), cv = average(gm, r);
  Plane a(mask.size()), b(mask.size());
  for (size_t i = 0; i < mask.size(); ++i) { a[i] = (cv[i] - mg[i] * mm[i]) / (vg[i] - mg[i] * mg[i] + 4e-4f); b[i] = mm[i] - a[i] * mg[i]; }
  a = average(a, r); b = average(b, r);
  for (size_t i = 0; i < mask.size(); ++i) { const float v = a[i] * guide[i] + b[i]; mask[i] = std::clamp(firm ? (v - .1f) / .8f : v, 0.f, 1.f); }
}
} // namespace

struct Segmenter::Models {
  QString folder;
  Ort::Env env{ORT_LOGGING_LEVEL_ERROR, "plainshow-photo"};
  struct Opened { std::unique_ptr<Ort::Session> session; bool card = false; };
  std::map<QString, Opened> open;
  std::vector<Ort::ConstEpDevice> card; // the graphics card, when it is one to use
  bool looked = false;
  QByteArray seen; // the picture the features below belong to
  std::vector<std::string> names;
  std::vector<Ort::Value> features;

  void fetch(const File &file, const Job &job, double from, double to) {
    const auto path = folder + "/" + file.name;
    if (QFileInfo(path).size() == file.size) return; // checked when it was saved
    QDir().mkpath(folder);
    QNetworkAccessManager net;
    QNetworkRequest request(QUrl(file.address ? QString(file.address) : (file.name == QLatin1String(LIGHT.name) ? LIGHT_SOURCE : SOURCE) + file.name));
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::NoLessSafeRedirectPolicy);
    request.setTransferTimeout(30000);
    QSaveFile out(path);
    if (!out.open(QIODevice::WriteOnly)) throw Problem{"The model could not be saved. Check the disk space."};
    QCryptographicHash hash(QCryptographicHash::Sha256);
    std::unique_ptr<QNetworkReply> reply(net.get(request));
    QEventLoop loop;
    QTimer watch;
    qint64 got = 0;
    bool written = true;
    auto take = [&] {
      auto data = reply->readAll();
      hash.addData(data);
      written = written && out.write(data) == data.size();
      got += data.size();
      job.progress(from + (to - from) * std::min(1., double(got) / file.size), "Downloading the model");
    };
    QObject::connect(reply.get(), &QNetworkReply::readyRead, &loop, take);
    QObject::connect(reply.get(), &QNetworkReply::finished, &loop, &QEventLoop::quit);
    QObject::connect(&watch, &QTimer::timeout, &loop, [&] { if (*job.stop) reply->abort(); });
    watch.start(100);
    if (!reply->isFinished()) loop.exec();
    if (*job.stop) throw Stopped{};
    if (reply->error() != QNetworkReply::NoError) throw Problem{"The model could not be downloaded. Connect to the internet and try again."};
    take();
    if (!written) throw Problem{"The model could not be saved. Check the disk space."};
    if (hash.result().toHex() != file.sha256 || !out.commit()) throw Problem{"The downloaded model was damaged. Try again."};
  }
  // NVIDIA cards do the work many times faster, with nothing but their usual driver.
  void findCard() {
    if (std::exchange(looked, true)) return;
    const auto wanted = qEnvironmentVariable("PLAINSHOW_GPU"); // off, or any for tests
    if (wanted == "off") return;
#ifdef Q_OS_WIN
    const auto plugin = QCoreApplication::applicationDirPath() + "/onnxruntime_providers_webgpu.dll";
    const auto path = plugin.toStdWString();
#else
    const auto plugin = QCoreApplication::applicationDirPath() + "/libonnxruntime_providers_webgpu.so";
    const auto path = QFile::encodeName(plugin).toStdString();
#endif
    if (!QFileInfo::exists(plugin)) return;
    try {
      env.RegisterExecutionProviderLibrary("webgpu", path);
      for (const auto &device : env.GetEpDevices())
        if (QByteArray(device.EpName()).startsWith("WebGpu") && (device.Device().VendorId() == 0x10DE || wanted == "any")) { card = {device}; break; }
    } catch (const std::exception &problem) { qWarning("Graphics card: %s", problem.what()); card.clear(); }
    if (!card.empty()) qInfo("Models run on the graphics card");
  }
  Ort::Session &session(const File &file, bool fast = true) {
    findCard();
    auto &slot = open[file.name];
    if (!slot.session && fast && !card.empty()) {
      try {
        Ort::SessionOptions options;
        options.AppendExecutionProvider_V2(env, card, std::unordered_map<std::string, std::string>{});
        slot = {std::make_unique<Ort::Session>(env, where(file).c_str(), options), true};
      } catch (const std::exception &problem) { qWarning("Graphics card: %s", problem.what()); }
    }
    if (!slot.session) {
      Ort::SessionOptions options;
      // Leave room for the interface to stay smooth.
      options.SetIntraOpNumThreads(std::clamp(QThread::idealThreadCount() - 2, 1, 8));
      // Memory goes back to the system after each run instead of being kept.
      options.DisableCpuMemArena();
      options.SetGraphOptimizationLevel(GraphOptimizationLevel::ORT_ENABLE_ALL);
      slot = {std::make_unique<Ort::Session>(env, where(file).c_str(), options), false};
    }
    return *slot.session;
  }
#ifdef Q_OS_WIN
  std::wstring where(const File &file) const { return (folder + "/" + file.name).toStdWString(); }
#else
  std::string where(const File &file) const { return QFile::encodeName(folder + "/" + file.name).toStdString(); }
#endif
  // All answers of a model. Ones from the graphics card that make no sense are worked out again without it.
  std::vector<Ort::Value> ask(const File &file, Plane &data, int size, std::vector<std::string> *outputs = nullptr) {
    session(file);
    if (open[file.name].card) {
      try {
        auto out = infer(session(file), data, size, outputs);
        if (std::all_of(out.begin(), out.end(), [](const Ort::Value &one) {
              const auto numbers = floats(one);
              return std::all_of(numbers.begin(), numbers.end(), [](float v) { return std::isfinite(v); });
            })) return out;
        qWarning("Graphics card: %s gave numbers that make no sense", file.name);
      } catch (const std::exception &problem) { qWarning("Graphics card: %s", problem.what()); }
      open.erase(file.name);
      session(file, false); // stays without the card from here on
    }
    return infer(session(file), data, size, outputs);
  }
  static std::vector<Ort::Value> infer(Ort::Session &session, Plane &data, int size, std::vector<std::string> *outputs = nullptr) {
    Ort::AllocatorWithDefaultOptions allocator;
    auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    const int64_t shape[] = {1, 3, size, size};
    auto in = session.GetInputNameAllocated(0, allocator);
    std::vector<std::string> names;
    for (size_t i = 0; i < session.GetOutputCount(); ++i) names.push_back(session.GetOutputNameAllocated(i, allocator).get());
    std::vector<const char *> out;
    for (auto &name : names) out.push_back(name.c_str());
    const char *inputs[] = {in.get()};
    std::vector<Ort::Float16_t> half;
    Ort::Value value{nullptr};
    if (session.GetInputTypeInfo(0).GetTensorTypeAndShapeInfo().GetElementType() == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16) {
      half.reserve(data.size());
      for (float v : data) half.emplace_back(v);
      value = Ort::Value::CreateTensor<Ort::Float16_t>(memory, half.data(), half.size(), shape, 4);
    } else value = Ort::Value::CreateTensor<float>(memory, data.data(), data.size(), shape, 4);
    auto result = session.Run({}, inputs, &value, 1, out.data(), out.size());
    if (outputs) *outputs = names;
    return result;
  }
  static Plane floats(const Ort::Value &value) {
    auto info = value.GetTensorTypeAndShapeInfo();
    const auto count = info.GetElementCount();
    if (info.GetElementType() == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16) {
      Plane out(count);
      auto from = value.GetTensorData<Ort::Float16_t>();
      for (size_t i = 0; i < count; ++i) out[i] = from[i].ToFloat();
      return out;
    }
    auto from = value.GetTensorData<float>();
    return Plane(from, from + count);
  }

  // The thing at a point. `way` 0 is the most likely answer, 1 the next one and so on.
  // With `like`, a mask that was found otherwise, it looks inside its outline and takes the answer closest to it.
  Plane object(const Job &job, QPointF at, int way, double from = 0, const Plane *like = nullptr) {
    auto check = [&] { if (*job.stop) throw Stopped{}; };
    fetch(ENCODER, job, from, from + (.5 - from) * .8);
    fetch(DECODER, job, from + (.5 - from) * .8, .5);
    auto key = QCryptographicHash::hash(job.picture, QCryptographicHash::Sha256);
    if (key != seen) {
      job.progress(.55, "Reading the photo");
      session(ENCODER);
      check();
      auto data = input(job.picture, N);
      features = ask(ENCODER, data, N, &names);
      seen = key;
    }
    check();
    job.progress(.85, "Finding the object");
    auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    std::vector<float> point = {float(at.x() * N), float(at.y() * N)}, label = {1};
    float none[] = {0};
    if (like) {
      int left = N, top = N, right = -1, bottom = -1;
      for (int y = 0; y < N; ++y) for (int x = 0; x < N; ++x) if ((*like)[size_t(y) * N + x] > .5f) {
        left = std::min(left, x), right = std::max(right, x), top = std::min(top, y), bottom = std::max(bottom, y);
      }
      if (right > left && bottom > top) {
        point.insert(point.begin(), {float(left), float(top), float(right), float(bottom)});
        label.insert(label.begin(), {2, 3}); // the corners of a box
      }
    }
    Plane before(256 * 256, 0.f);
    const int64_t s2[] = {1, int64_t(label.size()), 2}, s1[] = {1, int64_t(label.size())}, s4[] = {1, 1, 256, 256}, s0[] = {1};
    std::vector<const char *> in;
    std::vector<Ort::Value> values;
    for (size_t i = 0; i < features.size(); ++i) {
      auto shape = features[i].GetTensorTypeAndShapeInfo().GetShape();
      in.push_back(names[i].c_str());
      values.push_back(Ort::Value::CreateTensor<float>(memory, features[i].GetTensorMutableData<float>(), features[i].GetTensorTypeAndShapeInfo().GetElementCount(), shape.data(), shape.size()));
    }
    for (auto name : {"point_coords", "point_labels", "mask_input", "has_mask_input"}) in.push_back(name);
    values.push_back(Ort::Value::CreateTensor<float>(memory, point.data(), point.size(), s2, 3));
    values.push_back(Ort::Value::CreateTensor<float>(memory, label.data(), label.size(), s1, 2));
    values.push_back(Ort::Value::CreateTensor<float>(memory, before.data(), before.size(), s4, 4));
    values.push_back(Ort::Value::CreateTensor<float>(memory, none, 1, s0, 1));
    const char *out[] = {"masks", "iou_predictions"};
    auto result = session(DECODER, false).Run({}, in.data(), values.data(), values.size(), out, 2);
    auto shape = result[0].GetTensorTypeAndShapeInfo().GetShape();
    auto score = result[1].GetTensorData<float>();
    const int side = int(shape.back()), count = int(shape[1]);
    // It gives several answers, from a part of the thing to all of it; the most likely one first.
    std::vector<int> order(count);
    std::iota(order.begin(), order.end(), 0);
    std::vector<float> rank(score, score + count);
    if (like) for (int i = 0; i < count; ++i) {
      const float *one = result[0].GetTensorData<float>() + size_t(i) * side * side;
      size_t both = 0, either = 0;
      for (int y = 0; y < side; ++y) for (int x = 0; x < side; ++x) {
        const bool a = one[size_t(y) * side + x] > 0, b = (*like)[size_t(y * N / side) * N + size_t(x * N / side)] > .5f;
        both += a && b, either += a || b;
      }
      rank[size_t(i)] = either ? float(both) / float(either) : 0;
    }
    std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return rank[size_t(a)] > rank[size_t(b)]; });
    const int best = order[size_t(way % count)];
    auto mask = enlarge(result[0].GetTensorData<float>() + size_t(best) * side * side, side);
    soften(mask);
    follow(mask, job.picture, 6);
    return mask;
  }
  // A point well inside a mask, for the object model to start from.
  static QPointF inside(const Plane &mask) {
    auto wide = average(mask, 40);
    const size_t at = size_t(std::max_element(wide.begin(), wide.end()) - wide.begin());
    return {(double(at % N) + .5) / N, (double(at / N) + .5) / N};
  }
  Plane subject(const Job &job, bool light) {
    auto check = [&] { if (*job.stop) throw Stopped{}; };
    const auto &file = light ? LIGHT : SUBJECT;
    fetch(file, job, 0, .4);
    job.progress(.45, "Finding the subject");
    session(file);
    check();
    auto data = input(job.picture, N, light);
    auto all = ask(file, data, N);
    auto mask = floats(light ? all.front() : all.back());
    check();
    if (mask.size() != size_t(N) * N) throw Problem{"The model gave an unexpected answer."};
    if (light) {
      const auto [low, high] = std::minmax_element(mask.begin(), mask.end());
      const float from = *low, range = std::max(*high - from, 1e-4f);
      for (auto &v : mask) v = (v - from) / range;
    } else if (std::any_of(mask.begin(), mask.end(), [](float v) { return v < -.01f || v > 1.01f; })) soften(mask);
    return mask;
  }

  // The photo in tiles that overlap and fade into each other. Only one row of them is in memory.
  QByteArray clean(const Job &job) {
    constexpr int T = 512, edge = 64;
    const int w = job.size.width(), h = job.size.height();
    fetch(DENOISE, job, 0, .15);
    job.progress(.15, "Removing the noise");
    auto starts = [](int length) {
      std::vector<int> all{0};
      while (all.back() + T < length) all.push_back(std::min(all.back() + T - edge, length - T));
      return all;
    };
    const auto across = starts(w), down = starts(h);
    auto from = reinterpret_cast<const uchar *>(job.picture.constData());
    QByteArray out(job.picture.size(), Qt::Uninitialized);
    auto to = reinterpret_cast<uchar *>(out.data());
    auto mirror = [](int i, int length) { // a photo smaller than a tile goes back and forth
      const int around = std::max(1, 2 * length - 2);
      i %= around;
      return i < length ? i : around - i;
    };
    Plane sum(size_t(w) * T * 3, 0.f), weight(size_t(w) * T, 0.f), data(size_t(T) * T * 3);
    size_t n = 0;
    for (size_t row = 0; row < down.size(); ++row) {
      const int top = down[row];
      for (const int left : across) {
        if (*job.stop) throw Stopped{};
        for (int y = 0; y < T; ++y) for (int x = 0; x < T; ++x) {
          const uchar *p = from + (size_t(mirror(top + y, h)) * w + mirror(left + x, w)) * 4;
          for (int c = 0; c < 3; ++c) data[(size_t(c) * T + y) * T + x] = p[c] / 255.f;
        }
        const auto made = floats(ask(DENOISE, data, T)[0]);
        if (made.size() != data.size()) throw Problem{"The model gave an unexpected answer."};
        for (int y = 0; y < std::min(T, h); ++y) for (int x = 0; x < std::min(T, w); ++x) {
          const float a = float(std::min({x + 1, T - x, edge})) * float(std::min({y + 1, T - y, edge})) / (edge * edge);
          const size_t at = size_t(y) * w + left + x;
          for (int c = 0; c < 3; ++c) sum[at * 3 + c] += made[(size_t(c) * T + y) * T + x] * a;
          weight[at] += a;
        }
        job.progress(.15 + .85 * double(++n) / double(across.size() * down.size()), "Removing the noise");
      }
      // What no later tile touches is ready; the rest moves up.
      const int ready = (row + 1 < down.size() ? down[row + 1] : h) - top;
      for (int y = 0; y < ready; ++y) for (int x = 0; x < w; ++x) {
        const size_t at = size_t(y) * w + x;
        uchar *p = to + (size_t(top + y) * w + x) * 4;
        for (int c = 0; c < 3; ++c) p[c] = uchar(std::lround(std::clamp(sum[at * 3 + c] / weight[at], 0.f, 1.f) * 255));
        p[3] = 255;
      }
      if (row + 1 < down.size()) {
        std::copy(sum.begin() + ptrdiff_t(ready) * w * 3, sum.end(), sum.begin());
        std::fill(sum.end() - ptrdiff_t(ready) * w * 3, sum.end(), 0.f);
        std::copy(weight.begin() + ptrdiff_t(ready) * w, weight.end(), weight.begin());
        std::fill(weight.end() - ptrdiff_t(ready) * w, weight.end(), 0.f);
      }
    }
    return out;
  }

  Plane find(const Job &job) {
    auto check = [&] { if (*job.stop) throw Stopped{}; };
    if (job.kind == "sky") {
      fetch(SKY, job, 0, .5);
      job.progress(.55, "Finding the sky");
      session(SKY);
      check();
      auto data = input(job.picture, 320);
      auto mask = enlarge(floats(ask(SKY, data, 320)[0]).data(), 320);
      check();
      job.progress(.9, "Following the edges");
      follow(mask, job.picture, 12);
      return job.way % 2 ? object(job, inside(mask), 0, .45, &mask) : mask;
    }
    if (job.kind == "depth") { // 1 is near, 0 far away
      // The exact model needs about 3.5 GB while it works.
      const bool scarce = freeMemory() < qint64(5) << 30;
      const auto &file = scarce ? DEPTH : DEPTH_LARGE;
      fetch(file, job, 0, .5);
      job.progress(.55, "Measuring the depth");
      check();
      const int side = scarce ? 518 : 672;
      auto data = input(job.picture, side);
      auto depths = floats(ask(file, data, side)[0]);
      if (!scarce) open.erase(file.name); // too large to keep
      check();
      if (depths.size() != size_t(side) * side) throw Problem{"The model gave an unexpected answer."};
      // Along its outer edge the model guesses; what is just inside goes on to there.
      for (int y = 0; y < side; ++y) for (int x = 0; x < side; ++x) {
        const int a = std::clamp(x, 5, side - 6), b = std::clamp(y, 5, side - 6);
        if (a != x || b != y) depths[size_t(y) * side + x] = 2 * depths[size_t(b) * side + a] - depths[size_t(2 * b - y) * side + 2 * a - x];
      }
      // A few odd points must not squeeze all the rest together.
      auto sorted = depths;
      std::sort(sorted.begin(), sorted.end());
      const float low = sorted[sorted.size() / 200], range = std::max(sorted[sorted.size() - 1 - sorted.size() / 200] - low, 1e-4f);
      for (auto &v : depths) v = std::clamp((v - low) / range, 0.f, 1.f);
      job.progress(.9, "Following the edges");
      auto map = enlarge(depths.data(), side);
      follow(map, job.picture, 5, false);
      return map;
    }
    if (job.kind == "surface") { // 1 to 127 is how much it reflects, and 128 more for what lies flat; 0 is the sky
      fetch(SURFACE, job, 0, .6);
      job.progress(.65, "Feeling the surfaces");
      session(SURFACE);
      check();
      constexpr int side = 512, kinds = 150;
      auto data = input(job.picture, side);
      const auto score = floats(ask(SURFACE, data, side)[0]);
      check();
      if (score.size() != size_t(kinds) * side * side) throw Problem{"The model gave an unexpected answer."};
      Plane out(size_t(N) * N);
      std::vector<float> felt(size_t(side) * side);
      for (size_t i = 0; i < felt.size(); ++i) {
        float most = -1e9f, sum = 0, shine = 0, flat = 0, sky = 0;
        for (int k = 0; k < kinds; ++k) most = std::max(most, score[size_t(k) * felt.size() + i]);
        for (int k = 0; k < kinds; ++k) {
          const float p = std::exp(score[size_t(k) * felt.size() + i] - most);
          if (p < .01f) continue;
          const bool water = WATER.contains(k), lies = GROUND.contains(k);
          sum += p;
          if (water || lies) flat += p;
          if (k == 2) sky += p;
          shine += p * (water ? .97f : lies ? GROUND.at(k) : SHINE.contains(k) ? SHINE.at(k) : .2f);
        }
        const float value = sky > sum / 2 ? 0 : std::clamp(shine / sum, 0.f, 1.f) * 126 + 1;
        // Water is told from wet ground by its last step, see search() in src/ui/images.ts.
        felt[i] = (sky > sum / 2 ? 0 : flat > sum / 2 ? 128 + value : value) / 255;
      }
      for (int y = 0; y < N; ++y) for (int x = 0; x < N; ++x) out[size_t(y) * N + x] = felt[size_t(y / 2) * side + x / 2];
      return out;
    }
    if (job.kind == "scene") { // 512 numbers around the middle, which the page compares with its scenes
      fetch(SCENE, job, 0, .8);
      job.progress(.85, "Recognising the scene");
      session(SCENE);
      check();
      constexpr int side = 224;
      auto data = input(job.picture, side);
      // This model was trained with slightly different averages.
      const float mean[] = {.48145466f, .4578275f, .40821073f}, spread[] = {.26862954f, .26130258f, .27577711f}, m[] = {.485f, .456f, .406f}, s[] = {.229f, .224f, .225f};
      for (size_t i = 0; i < data.size(); ++i) { const size_t c = i / (side * side); data[i] = (data[i] * s[c] + m[c] - mean[c]) / spread[c]; }
      auto seen = floats(ask(SCENE, data, side)[0]);
      check();
      if (seen.size() != 512) throw Problem{"The model gave an unexpected answer."};
      float most = 1e-6f;
      for (float v : seen) most = std::max(most, std::abs(v));
      for (auto &v : seen) v = v / most / 2 + .5f;
      return seen;
    }
    if (job.kind == "object") return object(job, job.point, job.way);
    // The exact model needs about 7 GB while it works. Asked again, each next way is another model.
    const bool scarce = freeMemory() < qint64(9) << 30;
    const int way = job.way % (scarce ? 2 : 3);
    auto mask = subject(job, scarce || way > 0);
    check();
    if (way == (scarce ? 1 : 2)) {
      const auto first = mask;
      mask = object(job, inside(first), 0, .45, &first);
    }
    if (job.kind == "background") for (auto &v : mask) v = 1 - v;
    return mask;
  }
};

Segmenter::Segmenter(QString folder, QObject *parent) : QObject(parent), worker(new QObject), models(std::make_shared<Models>()) {
  models->folder = folder;
  worker->moveToThread(&thread);
  connect(&thread, &QThread::finished, worker, &QObject::deleteLater);
  thread.start();
}
Segmenter::~Segmenter() {
  thread.quit();
  thread.wait();
}
void Segmenter::run(Job job) {
  // Hand progress and results back to the thread that asked.
  auto progress = job.progress;
  auto done = job.done;
  auto stop = job.stop;
  job.progress = [this, progress](double part, QString text) { QMetaObject::invokeMethod(this, [=] { progress(part, text); }); };
  QMetaObject::invokeMethod(worker, [this, job, done, stop, models = models] {
    QByteArray out;
    QString error;
    try {
      if (*stop) throw Stopped{};
      if (job.size.isEmpty() || job.picture.size() != qsizetype(job.size.width()) * job.size.height() * 4) throw Problem{"The picture could not be read."};
      if (job.kind == "clean") out = models->clean(job);
      else {
        auto mask = models->find(job);
        if (job.kind == "depth") { // all first bytes, then all second ones: slopes need more than 256 steps
          out.resize(mask.size() * 2);
          for (size_t i = 0; i < mask.size(); ++i) {
            const int v = int(std::lround(std::clamp(mask[i], 0.f, 1.f) * 65535));
            out[qsizetype(i)] = char(uchar(v >> 8));
            out[qsizetype(mask.size() + i)] = char(uchar(v & 255));
          }
        } else {
          out.resize(mask.size());
          std::transform(mask.begin(), mask.end(), out.begin(), [](float v) { return char(uchar(std::lround(std::clamp(v, 0.f, 1.f) * 255))); });
        }
      }
    } catch (const Stopped &) { error = "Stopped"; }
    catch (const Problem &problem) { error = problem.text; }
    catch (const std::exception &problem) { qWarning("Segmentation: %s", problem.what()); error = "The mask could not be made on this computer."; }
    if (*stop) error = "Stopped";
    QMetaObject::invokeMethod(this, [=] { done(error.isEmpty() ? out : QByteArray(), error); });
  });
}
