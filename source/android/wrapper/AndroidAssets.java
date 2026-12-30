package io.researchsuites.app;

import android.content.res.AssetManager;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

final class AndroidAssets implements AssetSource {
    private final AssetManager assets;

    AndroidAssets(AssetManager assetManager) {
        this.assets = assetManager;
    }

    @Override
    public byte[] read(String str) throws IOException {
        try {
            InputStream open = this.assets.open("site/" + str, 2);
            try {
                return BackupStore.readAll(open);
            } finally {
                open.close();
            }
        } catch (FileNotFoundException e) {
            return null;
        }
    }
}
