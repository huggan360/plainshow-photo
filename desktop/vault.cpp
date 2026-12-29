#include "vault.h"
#ifdef Q_OS_WIN
#include <windows.h>

#include <wincred.h>
void vault(Operation mode, QString key, QString value, VaultDone done) {
  auto target = ("PlainShow/" + key).toStdWString();
  if (mode == Operation::Remove) {
    bool ok = CredDeleteW(target.c_str(), CRED_TYPE_GENERIC, 0);
    done(ok || GetLastError() == ERROR_NOT_FOUND, {});
    return;
  }
  if (mode == Operation::Read) {
    PCREDENTIALW c = nullptr;
    if (!CredReadW(target.c_str(), CRED_TYPE_GENERIC, 0, &c)) {
      done(false, {});
      return;
    }
    auto secret = QString::fromUtf8(reinterpret_cast<char *>(c->CredentialBlob),
                                    c->CredentialBlobSize);
    CredFree(c);
    done(true, secret);
    return;
  }
  auto bytes = value.toUtf8();
  CREDENTIALW item{};
  item.Type = CRED_TYPE_GENERIC;
  item.TargetName = target.data();
  item.Persist = CRED_PERSIST_LOCAL_MACHINE;
  item.CredentialBlobSize = DWORD(bytes.size());
  item.CredentialBlob = reinterpret_cast<LPBYTE>(bytes.data());
  done(CredWriteW(&item, 0), {});
}
#else
#include <qt6keychain/keychain.h>
void vault(Operation mode, QString key, QString value, VaultDone done) {
  QKeychain::Job *job;
  QKeychain::ReadPasswordJob *read = nullptr;
  if (mode == Operation::Read)
    job = read = new QKeychain::ReadPasswordJob("PlainShow");
  else if (mode == Operation::Remove)
    job = new QKeychain::DeletePasswordJob("PlainShow");
  else {
    auto write = new QKeychain::WritePasswordJob("PlainShow");
    write->setTextData(value);
    job = write;
  }
  job->setKey(key);
  job->setInsecureFallback(false);
  QObject::connect(job, &QKeychain::Job::finished, [=](QKeychain::Job *j) {
    done(!j->error() || (mode == Operation::Remove &&
                         j->error() == QKeychain::EntryNotFound),
         read ? read->textData() : QString());
  });
  job->start();
}
#endif
