package io.researchsuites.app;

import android.app.Application;
import java.io.File;
import java.io.IOException;
import java.math.BigInteger;
import java.security.SecureRandom;

public final class SuitesApp extends Application {
    static final int KEEP_BACKUPS = 60;
    static final int PORT = 38765;
    private String error;
    private LocalServer server;
    private String token;

    @Override
    public void onCreate() {
        super.onCreate();
        server();
    }

    synchronized LocalServer server() {
        LocalServer localServer;
        if (this.server != null) {
            localServer = this.server;
        } else {
            if (this.token == null) {
                this.token = new BigInteger(160, new SecureRandom()).toString(36);
            }
            try {
                File file = new File(getFilesDir(), "backups");
                BackupFolder open = BackupFolder.open(this);
                BackupStore backupStore = new BackupStore(file, KEEP_BACKUPS, open);
                open.settle(backupStore);
                LocalServer localServer2 = new LocalServer(PORT, this.token, new AndroidAssets(getAssets()), backupStore, LocalServer.DEFAULT_RELAY, null);
                localServer2.start();
                this.server = localServer2;
                this.error = null;
            } catch (IOException e) {
                this.error = e.getMessage();
            }
            localServer = this.server;
        }
        return localServer;
    }

    synchronized String token() {
        return this.token;
    }

    synchronized String startError() {
        return this.error;
    }
}
