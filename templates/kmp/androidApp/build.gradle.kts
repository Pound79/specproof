import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.nio.file.Path
import org.yaml.snakeyaml.LoaderOptions
import org.yaml.snakeyaml.Yaml
import org.yaml.snakeyaml.constructor.SafeConstructor
import org.yaml.snakeyaml.error.YAMLException

buildscript {
    repositories { mavenCentral() }
    dependencies { classpath("org.yaml:snakeyaml:2.6") }
}

plugins {
    id("com.android.application")
}

fun smokeTagFilter(directory: String): String {
    val configDir = Path.of(directory)
    require(configDir.isAbsolute && rootDir.toPath().toRealPath().startsWith(configDir.toRealPath())) {
        "specproofSmoke requires the absolute repository root containing the Gradle project"
    }
    val config = sequenceOf("specproof.config.yaml", "specproof.config.yml")
        .map { configDir.resolve(it) }
        .firstOrNull { Files.exists(it, NOFOLLOW_LINKS) } ?: error("Missing specproof.config.yaml or .yml")
    require(Files.isRegularFile(config, NOFOLLOW_LINKS) && Files.size(config) <= 1_048_576) {
        "Expected a regular specproof configuration no larger than 1 MiB"
    }
    val options = LoaderOptions().apply { isAllowDuplicateKeys = false }
    val yaml = Yaml(SafeConstructor(options))
    val document = try {
        Files.newBufferedReader(config).use { yaml.load<Any>(it) }
    } catch (_: YAMLException) {
        error("Invalid specproof configuration YAML")
    }
    val tags = (document as? Map<*, *>)?.get("tags") as? Map<*, *> ?: error("Expected tags mapping")
    val stateTags = setOf("@draft", "@human", "@out-of-scope", "@red-contract")
    val exclusions = listOf("slow", "generate").map { key ->
        val tag = tags[key]
        require(tag is String && Regex("""(?U)@[^@()\s\\]+""").matches(tag) && tag !in stateTags) {
            "tags.$key must be a single non-state tag"
        }
        tag
    }
    return (listOf("@draft", "@human", "@out-of-scope") + exclusions).joinToString(" and ") { "not $it" }
}

android {
    namespace = "example.counter"
    compileSdk = 37

    defaultConfig {
        applicationId = "example.counter"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        testInstrumentationRunner = "io.cucumber.android.runner.CucumberAndroidJUnitRunner"
        testInstrumentationRunnerArguments["optionsAnnotationPackage"] = "example.counter.test"
        providers.gradleProperty("specproofSmoke").orNull?.let { directory ->
            testInstrumentationRunnerArguments["tags"] = smokeTagFilter(directory)
        }
    }

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    packaging.resources.excludes += setOf("META-INF/LICENSE*", "META-INF/NOTICE*")
}

dependencies {
    implementation(project(":shared"))
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
    androidTestImplementation("io.cucumber:cucumber-android:7.19.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:core:1.5.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}
