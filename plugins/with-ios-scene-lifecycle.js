const {
    IOSConfig,
    withInfoPlist,
} = require('expo/config-plugins');

const SCENE_DELEGATE = `import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard
            let appDelegate = UIApplication.shared.delegate as? AppDelegate,
            let appWindow = appDelegate.window,
            let windowScene = scene as? UIWindowScene
        else {
            return
        }

        appWindow.windowScene = windowScene
        appWindow.makeKeyAndVisible()
        window = appWindow
    }
}
`;

function withIosSceneLifecycle(config)
{
    config = withInfoPlist(
        config,
        plistConfig =>
        {
            plistConfig.modResults.UIApplicationSceneManifest = {
                UIApplicationSupportsMultipleScenes: false,
                UISceneConfigurations: {
                    UIWindowSceneSessionRoleApplication: [
                        {
                            UISceneConfigurationName: 'Default Configuration',
                            UISceneDelegateClassName:
                                '$(PRODUCT_MODULE_NAME).SceneDelegate',
                        },
                    ],
                },
            };

            return plistConfig;
        }
    );
    return IOSConfig.XcodeProjectFile.withBuildSourceFile(
        config,
        {
            contents: SCENE_DELEGATE,
            filePath: 'SceneDelegate.swift',
            overwrite: true,
        }
    );
}

module.exports = withIosSceneLifecycle;
