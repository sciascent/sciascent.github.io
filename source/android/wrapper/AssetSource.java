package io.researchsuites.app;

import java.io.IOException;

interface AssetSource {
    byte[] read(String str) throws IOException;
}
