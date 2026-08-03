const {
    AndroidConfig,
    withAndroidManifest,
    withDangerousMod,
    withGradleProperties,
    withProjectBuildGradle,
} = require('expo/config-plugins');
const {
    copyFileSync,
    mkdirSync,
} = require('fs');
const { resolve } = require('path');

const LARGE_ICON_NAME = 'notification_large_icon';
const LARGE_ICON_PATH = `@drawable/${LARGE_ICON_NAME}`;
const PROPERTY_NAME =
    'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY';
const PROVIDER_NAME = 'expo.modules.filesystem.FileSystemFileProvider';

function withAndroidRuntime(config)
{
    config = withDangerousMod(
        config,
        [
            'android',
            dangerousConfig =>
            {
                const drawablePath = resolve(
                    dangerousConfig.modRequest.platformProjectRoot,
                    'app/src/main/res/drawable-nodpi'
                );
                const rawPath = resolve(
                    dangerousConfig.modRequest.platformProjectRoot,
                    'app/src/main/res/raw'
                );
                mkdirSync(
                    drawablePath,
                    {
                        recursive: true,
                    }
                );
                mkdirSync(
                    rawPath,
                    {
                        recursive: true,
                    }
                );
                copyFileSync(
                    resolve(
                        dangerousConfig.modRequest.projectRoot,
                        'assets/images/icon.png'
                    ),
                    resolve(
                        drawablePath,
                        `${LARGE_ICON_NAME}.png`
                    )
                );
                copyFileSync(
                    resolve(
                        dangerousConfig.modRequest.projectRoot,
                        'assets/sounds/sound.wav'
                    ),
                    resolve(
                        rawPath,
                        'sound.wav'
                    )
                );

                return dangerousConfig;
            },
        ]
    );
    config = withGradleProperties(
        config,
        propertiesConfig =>
        {
            const properties = propertiesConfig.modResults;
            const settings = {
                'org.gradle.problems.report': 'false',
                'org.gradle.warning.mode': 'none',
            };

            for (const [key, value] of Object.entries(settings))
            {
                const property = properties.find(
                    item => item.type === 'property' && item.key === key
                );

                if (property)
                {
                    property.value = value;
                }
                else
                {
                    properties.push(
                        {
                            key,
                            type: 'property',
                            value,
                        }
                    );
                }
            }

            return propertiesConfig;
        }
    );
    config = withProjectBuildGradle(
        config,
        buildConfig =>
        {
            const suppression = `
subprojects {
    tasks.withType(JavaCompile).configureEach {
        options.deprecation = false
        options.compilerArgs.addAll(["-Xlint:-deprecation", "-Xlint:none", "-nowarn"])
    }
    tasks.withType(org.jetbrains.kotlin.gradle.tasks.KotlinCompilationTask).configureEach {
        compilerOptions {
            suppressWarnings.set(true)
        }
    }
}
`;

            if (!buildConfig.modResults.contents.includes(suppression))
            {
                buildConfig.modResults.contents += suppression;
            }

            return buildConfig;
        }
    );

    return withAndroidManifest(
        config,
        manifestConfig =>
        {
            const application =
                AndroidConfig.Manifest.getMainApplicationOrThrow(
                    manifestConfig.modResults
                );
            const activity = AndroidConfig.Manifest.getMainActivityOrThrow(
                manifestConfig.modResults
            );
            application.$['android:usesCleartextTraffic'] = 'false';
            application['meta-data'] ??= [];
            application.provider ??= [];
            const largeIcon = application['meta-data'].find(
                item => item.$['android:name']
                    === 'expo.modules.notifications.large_notification_icon'
            );

            if (largeIcon)
            {
                largeIcon.$['android:resource'] = LARGE_ICON_PATH;
            }
            else
            {
                application['meta-data'].push(
                    {
                        $: {
                            'android:name':
                                'expo.modules.notifications.large_notification_icon',
                            'android:resource': LARGE_ICON_PATH,
                        },
                    }
                );
            }
            const soloader = application['meta-data'].find(
                item => item.$['android:name']
                    === 'com.facebook.soloader.enabled'
            );

            if (soloader)
            {
                soloader.$['android:value'] = 'true';
                soloader.$['tools:replace'] = 'android:value';
            }
            else
            {
                application['meta-data'].push(
                    {
                        $: {
                            'android:name': 'com.facebook.soloader.enabled',
                            'android:value': 'true',
                            'tools:replace': 'android:value',
                        },
                    }
                );
            }
            const fileProvider = application.provider.find(
                item => item.$['android:name'] === PROVIDER_NAME
            );

            if (!fileProvider)
            {
                application.provider.push(
                    {
                        $: {
                            'android:authorities':
                                '${applicationId}.FileSystemFileProvider',
                            'android:exported': 'false',
                            'android:grantUriPermissions': 'true',
                            'android:name': PROVIDER_NAME,
                            'tools:replace': 'android:authorities',
                        },
                        'meta-data': [
                            {
                                $: {
                                    'android:name':
                                        'android.support.FILE_PROVIDER_PATHS',
                                    'android:resource':
                                        '@xml/file_system_provider_paths',
                                },
                            },
                        ],
                    }
                );
            }
            activity.$['android:screenOrientation'] = 'sensorPortrait';
            application.property ??= [];
            const property = application.property.find(
                item => item.$['android:name'] === PROPERTY_NAME
            );

            if (property)
            {
                property.$['android:value'] = 'true';
            }
            else
            {
                application.property.push(
                    {
                        $: {
                            'android:name': PROPERTY_NAME,
                            'android:value': 'true',
                        },
                    }
                );
            }

            return manifestConfig;
        }
    );
}

module.exports = withAndroidRuntime;
