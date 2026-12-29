#pragma once
#include <QString>
#include <functional>
using VaultDone = std::function<void(bool, QString)>;
enum class Operation { Read, Write, Remove };
void vault(Operation mode, QString key, QString value, VaultDone done);
