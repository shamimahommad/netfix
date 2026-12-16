-keepattributes Signature
-keepattributes *Annotation*
-keepattributes InnerClasses

-dontwarn kotlin.serialization.**
-keep,includedescriptorclasses class net.mugdho.merchant.core.model.** { *; }
-keepclassmembers class net.mugdho.merchant.core.model.** { *; }

# Keep kotlinx.serialization serializers and companions
-if @kotlinx.serialization.Serializable class **
-keepclassmembers class <1> {
    static <1>$Companion Companion;
}
-keepclassmembers class net.mugdho.merchant.core.model.**$Companion {
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclassmembers class net.mugdho.merchant.core.model.**$$serializer {
    *;
}

# Retrofit & OkHttp
-keepclassmembers,allowshrinking,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn retrofit2.**
