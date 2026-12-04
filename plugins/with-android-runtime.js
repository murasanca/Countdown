const {
    AndroidConfig,
    withAndroidManifest,
    withAppBuildGradle,
    withDangerousMod,
    withFinalizedMod,
    withMainActivity,
    withProjectBuildGradle,
    withSettingsGradle,
    XML,
} = require('expo/config-plugins');
const {
    cpSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    renameSync,
    rmSync,
    writeFileSync,
} = require('fs');
const { resolve } = require('path');
const { PNG } = require('pngjs');

const PROVIDER_NAME = 'expo.modules.filesystem.FileSystemFileProvider';
const FRESCO_VERSION = '3.9.0';
const GRADLE_VERSION = '9.9.3';
const GRADLE_SHA256 = '4f2135b741f272acc88c168a52202a0a63fceee0cd61ee753da79694cd2b1e4b';
const KOTLIN_PLUGIN_VERSION = '2.4.20';

const APP_WINDOW_STYLE = 'CountdownAppWindowTraits';
const SPLASH_WINDOW_STYLE = 'CountdownSplashWindowTraits';
const APP_WINDOW_PARENT = 'Theme.AppCompat.DayNight.NoActionBar';
const SPLASH_WINDOW_PARENT = 'Theme.SplashScreen';

function writeWindowStyles(resourceRoot)
{
    const lightNavigationBar = '<item name="android:windowLightNavigationBar">true</item>';
    const noNavigationContrast = '<item name="android:enforceNavigationBarContrast">false</item>';
    const preferredSplashIcon = '<item name="android:windowSplashScreenBehavior">icon_preferred</item>';
    const styles = [
        [27, APP_WINDOW_STYLE, APP_WINDOW_PARENT, [lightNavigationBar]],
        [29, APP_WINDOW_STYLE, APP_WINDOW_PARENT, [lightNavigationBar, noNavigationContrast]],
        [33, SPLASH_WINDOW_STYLE, SPLASH_WINDOW_PARENT, [preferredSplashIcon]],
    ];

    for (const [api, name, parent, items] of styles)
    {
        const directory = resolve(resourceRoot, `values-v${api}`);
        const xml = [
            '<resources>',
            `  <style name="${name}" parent="${parent}">`,
            ...items.map(item => `    ${item}`),
            '  </style>',
            '</resources>',
            '',
        ].join('\n');
        mkdirSync(directory, { recursive: true });
        writeFileSync(resolve(directory, 'countdown_window_styles.xml'), xml);
    }
}

function setWindowStyle(styles, name, base, parent, platformItems)
{
    const style = styles.find(item => item.$.name === name);
    if (!style)
    {
        return;
    }

    style.$.parent = base;
    style.item = style.item?.filter(item => !platformItems.has(item.$.name));

    if (!styles.some(item => item.$.name === base))
    {
        styles.push({ $: { name: base, parent } });
    }
}

async function finalizeManifest(platformRoot)
{
    const path = resolve(platformRoot, 'app/src/main/AndroidManifest.xml');
    const xml = await XML.readXMLAsync({ path });
    const storagePermission = xml.manifest['uses-permission']?.find(
        item => item.$['android:name'] === 'android.permission.WRITE_EXTERNAL_STORAGE'
    );
    if (storagePermission)
    {
        storagePermission.$['android:maxSdkVersion'] = '28';
    }
    await XML.writeXMLAsync({ path, xml });
}

async function removeUnusedResources(resourceRoot, adaptiveIcon)
{
    const raw = resolve(resourceRoot, 'raw');
    rmSync(resolve(raw, 'sound.wav'), { force: true });
    rmSync(resolve(resourceRoot, 'drawable-nodpi/notification_large_icon.png'), { force: true });
    rmSync(resolve(resourceRoot, 'drawable/ic_launcher_background.xml'), { force: true });

    const stringsPath = resolve(resourceRoot, 'values/strings.xml');
    const strings = await XML.readXMLAsync({ path: stringsPath });
    strings.resources.string = strings.resources.string.filter(
        item => item.$.name !== 'expo_splash_screen_resize_mode'
    );
    await XML.writeXMLAsync({ path: stringsPath, xml: strings });

    mkdirSync(raw, { recursive: true });
    // The Expo system UI module reads the app's override through its library resource ID.
    writeFileSync(
        resolve(raw, 'countdown_keep.xml'),
        '<resources xmlns:tools="http://schemas.android.com/tools" '
        + 'tools:keep="@string/expo_system_ui_user_interface_style"/>\n'
    );

    if (!adaptiveIcon?.foregroundImage)
    {
        const colorsPath = resolve(resourceRoot, 'values/colors.xml');
        const colors = await XML.readXMLAsync({ path: colorsPath });
        colors.resources.color = colors.resources.color.filter(
            item => item.$.name !== 'iconBackground'
        );
        await XML.writeXMLAsync({ path: colorsPath, xml: colors });

        for (const directory of readdirSync(resourceRoot))
        {
            if (/^mipmap-.*dpi$/.test(directory))
            {
                for (const extension of ['png', 'webp'])
                {
                    rmSync(resolve(resourceRoot, directory, `ic_launcher_foreground.${extension}`), {
                        force: true,
                    });
                }
            }
        }
    }
}

function configureLauncherArtwork(resourceRoot, artworkPath)
{
    const mask = PNG.sync.read(readFileSync(artworkPath));
    for (let index = 0; index < mask.data.length; index += 4)
    {
        const luminance = .2126 * mask.data[index]
            + .7152 * mask.data[index + 1]
            + .0722 * mask.data[index + 2];
        mask.data[index + 3] = Math.round(mask.data[index + 3] * luminance / 255);
        mask.data.fill(255, index, index + 3);
    }
    const drawableRoot = resolve(resourceRoot, 'drawable-nodpi');
    mkdirSync(drawableRoot, { recursive: true });
    writeFileSync(resolve(drawableRoot, 'countdown_icon_monochrome.png'), PNG.sync.write(mask));

    const adaptiveRoot = resolve(resourceRoot, 'mipmap-anydpi-v26');
    for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml'])
    {
        const path = resolve(adaptiveRoot, name);
        const xml = readFileSync(path, 'utf8').replace(
            '<foreground android:drawable="@mipmap/ic_launcher_foreground"/>',
            '<foreground><inset android:drawable="@mipmap/ic_launcher_foreground" '
            + 'android:inset="15%"/></foreground>'
        ).replace(
            '</adaptive-icon>',
            '    <monochrome><inset android:drawable="@drawable/countdown_icon_monochrome" '
            + 'android:inset="15%"/></monochrome>\n</adaptive-icon>'
        );
        writeFileSync(path, xml);
    }

    for (const directory of readdirSync(resourceRoot))
    {
        if (!/^mipmap-(?:m|h|xh|xxh|xxxh)dpi$/.test(directory))
        {
            continue;
        }

        const mipmapPath = resolve(resourceRoot, directory);
        for (const name of readdirSync(mipmapPath))
        {
            if (/^ic_launcher\.(?:png|webp)$/.test(name))
            {
                renameSync(
                    resolve(mipmapPath, name),
                    resolve(mipmapPath, name.replace('ic_launcher', 'countdown_launcher_art'))
                );
            }
        }
    }

    // The legacy Material square keyline is 152 units on a 192-unit canvas.
    const values = resolve(resourceRoot, 'mipmap');
    mkdirSync(values, { recursive: true });
    writeFileSync(
        resolve(values, 'ic_launcher.xml'),
        '<inset xmlns:android="http://schemas.android.com/apk/res/android" '
        + 'android:drawable="@mipmap/countdown_launcher_art" android:inset="10.4167%"/>\n'
    );
}

function configureGradleWrapper(platformRoot)
{
    const path = resolve(platformRoot, 'gradle/wrapper/gradle-wrapper.properties');
    const properties = readFileSync(path, 'utf8')
        .replace(/gradle-[0-9.]+-bin\.zip/, `gradle-${GRADLE_VERSION}-bin.zip`)
        .replace(/^distributionSha256Sum=.*\n?/m, '')
        .trimEnd();
    writeFileSync(path, `${properties}\ndistributionSha256Sum=${GRADLE_SHA256}\n`);
}

function withAndroidRuntime(config)
{
    config = withDangerousMod(
        config,
        [
            'android',
            dangerousConfig =>
            {
                const resourceRoot = resolve(
                    dangerousConfig.modRequest.platformProjectRoot,
                    'app/src/main/res'
                );
                cpSync(resolve(__dirname, 'android-res'), resourceRoot, { recursive: true });
                writeWindowStyles(resourceRoot);

                return dangerousConfig;
            },
        ]
    );
    config = withFinalizedMod(
        config,
        [
            'android',
            async finalConfig =>
            {
                const resourceRoot = resolve(
                    finalConfig.modRequest.platformProjectRoot,
                    'app/src/main/res'
                );
                const path = resolve(resourceRoot, 'values/styles.xml');
                const xml = await XML.readXMLAsync({ path });
                const styles = xml.resources.style;

                setWindowStyle(
                    styles,
                    'AppTheme',
                    APP_WINDOW_STYLE,
                    APP_WINDOW_PARENT,
                    new Set([
                        'android:windowLightNavigationBar',
                        'android:enforceNavigationBarContrast',
                    ])
                );
                setWindowStyle(
                    styles,
                    'Theme.App.SplashScreen',
                    SPLASH_WINDOW_STYLE,
                    SPLASH_WINDOW_PARENT,
                    new Set(['android:windowSplashScreenBehavior'])
                );
                await XML.writeXMLAsync({ path, xml });

                await finalizeManifest(finalConfig.modRequest.platformProjectRoot);
                configureGradleWrapper(finalConfig.modRequest.platformProjectRoot);
                await removeUnusedResources(resourceRoot, finalConfig.android?.adaptiveIcon);


                const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
                for (const directory of readdirSync(resourceRoot))
                {
                    if (!/^mipmap-(?:m|h|xh|xxh|xxxh)dpi$/.test(directory))
                    {
                        continue;
                    }

                    const mipmapPath = resolve(resourceRoot, directory);
                    for (const name of readdirSync(mipmapPath))
                    {
                        if (!/^ic_launcher(?:_foreground|_round)?\.webp$/.test(name))
                        {
                            continue;
                        }

                        const iconPath = resolve(mipmapPath, name);
                        if (readFileSync(iconPath).subarray(0, 8).equals(pngSignature))
                        {
                            renameSync(iconPath, iconPath.replace(/\.webp$/, '.png'));
                        }
                    }
                }
                if (finalConfig.android?.adaptiveIcon?.foregroundImage)
                {
                    configureLauncherArtwork(
                        resourceRoot,
                        resolve(finalConfig.modRequest.projectRoot, finalConfig.android.adaptiveIcon.foregroundImage)
                    );
                }
                return finalConfig;
            },
        ]
    );
    config = withMainActivity(
        config,
        activityConfig =>
        {
            const activity = activityConfig.modResults;
            const legacyDelegate = /(DefaultReactActivityDelegate\(\s*this,\s*mainComponentName),\s*fabricEnabled(\s*\))/;
            if (activity.language === 'kt' && legacyDelegate.test(activity.contents))
            {
                activity.contents = activity.contents
                    .replace(legacyDelegate, '$1$2')
                    .replace(/^import com\.facebook\.react\.defaults\.DefaultNewArchitectureEntryPoint\.fabricEnabled\r?\n/m, '')
                    .replace('\n   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]', '');
            }
            return activityConfig;
        }
    );
    config = withSettingsGradle(
        config,
        gradleConfig =>
        {
            gradleConfig.modResults.contents =
                gradleConfig.modResults.contents.replace(
                    'expoAutolinking.useExpoVersionCatalog()',
                    `expoAutolinking.useExpoVersionCatalog { version("fresco", "${FRESCO_VERSION}"); version("kotlin", "${KOTLIN_PLUGIN_VERSION}") }`
                );
            return gradleConfig;
        }
    );
    config = withProjectBuildGradle(
        config,
        gradleConfig =>
        {
            gradleConfig.modResults.contents =
                gradleConfig.modResults.contents.replace(
                    /\burl ('https:\/\/www\.jitpack\.io')/,
                    'url = $1'
                );
            return gradleConfig;
        }
    );
    config = withAppBuildGradle(
        config,
        gradleConfig =>
        {
            const properties = [
                'ndkVersion',
                'namespace',
                'signingConfig',
                'shrinkResources',
                'crunchPngs',
                'useLegacyPackaging',
                'ignoreAssetsPattern',
            ].join('|');
            gradleConfig.modResults.contents =
                gradleConfig.modResults.contents.replace(
                    new RegExp(`^([ \t]*(?:${properties}))[ \t]+(?=[^= \t\r\n])`, 'gm'),
                    '$1 = '
                ).replace(
                    /^(dependencies \{)\r?\n(?!    implementation\(expoLibs\.fresco\))/m,
                    '$1\n    implementation(expoLibs.fresco)\n'
                    + '    implementation(expoLibs.fresco.middleware)\n'
                    + '    implementation(expoLibs.fresco.imagepipeline.okhttp3)\n'
                    + '    implementation(expoLibs.fresco.ui.common)\n'
                );
            return gradleConfig;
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
            delete activity.$['android:screenOrientation'];
            if (application.property)
            {
                application.property = application.property.filter(
                    item => item.$['android:name'] !==
                        'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY'
                );

                if (application.property.length === 0)
                {
                    delete application.property;
                }
            }

            return manifestConfig;
        }
    );
}

module.exports = withAndroidRuntime;
