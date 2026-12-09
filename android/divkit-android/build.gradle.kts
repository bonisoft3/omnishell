plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

group = "com.pronto"
version = "0.1.0"

android {
    namespace = "com.pronto.omnishell.android"
    compileSdk = 36

    defaultConfig {
        minSdk = 30
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

kotlin {
    jvmToolchain(21)
}

dependencies {
    api("com.pronto:omnishell-android:0.1.0") {
        exclude(group = "io.github.dokar3", module = "quickjs-kt-jvm")
    }
    api("io.github.dokar3:quickjs-kt-android:1.0.14")
    api("com.yandex.div:div:32.61.4")
    api("com.yandex.div:div-core:32.61.4")
    api("com.yandex.div:div-json:32.61.4")
    api("com.yandex.div:div-states:32.61.4")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.browser:browser:1.8.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.caverock:androidsvg-aar:1.4")
}
