# Meetzo ProGuard Rules

# Keep Application class
-keep class online.meetzo.app.MeetzoApplication { *; }

# Keep Hilt generated classes
-keep class dagger.hilt.** { *; }
-keep class dagger.hilt.android.** { *; }

# Keep Room entities and DAOs
-keep class online.meetzo.app.data.** { *; }

# Keep Retrofit interfaces
-keep interface online.meetzo.app.networking.apis.** { *; }

# Keep data classes for serialization
-keep class online.meetzo.app.networking.apis.** { *; }
-keep class online.meetzo.app.repository.** { *; }
-keep class online.meetzo.app.viewmodel.** { *; }
-keep class online.meetzo.app.utils.** { *; }

# Keep Kotlin coroutines
-keep class kotlinx.coroutines.** { *; }

# Keep Gson
-keep class com.google.gson.** { *; }
-keepattributes Signature
-keepattributes *Annotation*

# Keep OkHttp
-keep class okhttp3.** { *; }
-keep class okio.** { *; }

# Keep Coil
-keep class coil.** { *; }

# Keep Firebase
-keep class com.google.firebase.** { *; }

# Keep Capacitor
-keep class com.getcapacitor.** { *; }

# Keep Google Play Services
-keep class com.google.android.gms.** { *; }

# Keep Material3
-keep class androidx.compose.material3.** { *; }
-keep class androidx.compose.material.** { *; }

# Keep Navigation
-keep class androidx.navigation.** { *; }

# Keep Hilt Navigation
-keep class androidx.hilt.navigation.** { *; }

# Keep WorkManager
-keep class androidx.work.** { *; }

# Keep DataStore
-keep class androidx.datastore.** { *; }

# Keep Security Crypto
-keep class androidx.security.crypto.** { *; }

# Keep Biometric
-keep class androidx.biometric.** { *; }

# Keep CameraX
-keep class androidx.camera.** { *; }

# Keep Media3
-keep class androidx.media3.** { *; }

# Keep Java WebSocket
-keep class org.java_websocket.** { *; }

# Keep Sentry
-keep class io.sentry.** { *; }

# Keep Kotlinx Serialization
-keep class kotlinx.serialization.** { *; }

# Keep JWT
-keep class com.auth0.jwt.** { *; }

# Keep Google Identity
-keep class com.google.android.libraries.identity.** { *; }

# Keep Credentials
-keep class androidx.credentials.** { *; }

# Don't warn about missing classes
-dontwarn kotlinx.coroutines.**
-dontwarn com.google.firebase.**
-dontwarn com.getcapacitor.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn coil.**
-dontwarn androidx.camera.**
-dontwarn androidx.media3.**
-dontwarn org.java_websocket.**
-dontwarn io.sentry.**
-dontwarn kotlinx.serialization.**
-dontwarn com.auth0.jwt.**
-dontwarn com.google.android.libraries.identity.**
-dontwarn androidx.credentials.**
-dontwarn dagger.hilt.**

# Optimize
-optimizations !code/simplification/arithmetic,!code/simplification/cast,!field/*,!class/merging/*

# Keep line numbers for debugging
-keepattributes SourceFile,LineNumberTable

# Keep names for reflection
-keepnames class * implements java.io.Serializable
-keepclassmembers class * implements java.io.Serializable {
    static final long serialVersionUID;
    private static final java.io.ObjectStreamField[] serialPersistentFields;
    !static !transient <fields>;
    private void writeObject(java.io.ObjectOutputStream);
    private void readObject(java.io.ObjectInputStream);
    java.lang.Object writeReplace();
    java.lang.Object readResolve();
}

# Keep enum values
-keepclassmembers enum * {
    public static **[] values();
    public static ** valueOf(java.lang.String);
}

# Keep Parcelable
-keep class * implements android.os.Parcelable {
    public static final android.os.Parcelable$Creator *;
}