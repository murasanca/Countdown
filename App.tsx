import 'expo-sqlite/localStorage/install';

import {
    Gidole_400Regular,
    useFonts,
} from '@expo-google-fonts/gidole';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from
    '@expo/vector-icons/MaterialCommunityIcons';
import {
    setAudioModeAsync,
    useAudioPlayer,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { NavigationBar } from 'expo-navigation-bar';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import * as SplashScreen from 'expo-splash-screen';
import {
    Component,
    ErrorInfo,
    ReactNode,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import {
    Animated,
    Alert,
    AppState,
    BackHandler,
    Linking,
    PanResponder,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { Screen, ScreenContainer } from 'react-native-screens';
import {
    SafeAreaProvider,
    useSafeAreaInsets,
} from 'react-native-safe-area-context';

import appConfig from './app.json';
import sound from './assets/sounds/sound.wav';

type CountdownUnit = {
    critical: boolean;
    label: 'DAY' | 'HRS' | 'MIN' | 'SEC' | 'YRS';
    text: string;
    value: number;
};

type Timeline = {
    assignedAt: number;
    deadline: number;
    nextDeadline: number;
};

type AppSettings = {
    haptics: boolean;
    notifications: boolean;
    sound: boolean;
};

type LogEntry = {
    id: string;
    message: string;
    timestamp: number;
};

const CHANNEL_ID = 'countdown';
const DAILY_IDENTIFIER = 'countdown-24-hour';
const DAY_MILLISECONDS = 86400000;
const DAY_SECONDS = 86400;
const DAY_SECONDS_INVERSE = .000011574074074074073;
const EXPIRY_IDENTIFIER = 'countdown-expiry';
const HOUR_SECONDS = 3600;
const HOUR_SECONDS_INVERSE = .0002777777777777778;
const IMMEDIATE_TOLERANCE_MILLISECONDS = 1000;
const LOGS_STORAGE_KEY = 'countdown.logs';
const MAX_LOGS = 256;
const MILLISECONDS_PER_SECOND = 1000;
const MINUTE_SECONDS = 60;
const MINUTE_SECONDS_INVERSE = .016666666666666666;
const NOTIFICATION_CONTENT = {
    body: 'User Agreement Broken',
    priority: Notifications.AndroidNotificationPriority.MAX,
    sound: 'default' as const,
    title: 'Countdown',
    vibrate: [0, 250, 250, 250],
};
const PLAYER_OPTIONS = {
    keepAudioSessionActive: true,
    updateInterval: 1000,
};
const ROLLOVER_MILLISECONDS = 1000;
const SETTINGS_STORAGE_KEY = 'countdown.settings';
const DEFAULT_SETTINGS: AppSettings = {
    haptics: true,
    notifications: true,
    sound: true,
};
const DRAWER_ANIMATION_MILLISECONDS = 256;
const LINKS = [
    {
        icon: 'logo-discord' as const,
        label: 'Discord',
        url: 'https://discord.murasanca.com',
    },
    {
        icon: 'logo-github' as const,
        label: 'GitHub',
        url: 'https://github.murasanca.com',
    },
    {
        icon: 'shield-outline' as const,
        label: 'Privacy Policy',
        url: 'https://murasanca.com/PrivacyPolicyCountdown',
    },
    {
        icon: 'code-outline' as const,
        label: 'Source Code',
        url: 'https://countdown.murasanca.com',
    },
];
const SOUND = sound;
const STORAGE_KEY = 'countdown.timeline';
const YEAR_SECONDS = 31536000;
const YEAR_SECONDS_INVERSE = 3.1709791983764586e-8;
let logListener: ((logs: LogEntry[]) => void) | undefined;
let scheduling = Promise.resolve();

void SplashScreen.preventAutoHideAsync().catch(() => false);

Notifications.setNotificationHandler(
    {
        handleNotification: async () => ({
            shouldPlaySound: true,
            shouldSetBadge: false,
            shouldShowBanner: true,
            shouldShowList: true,
        }),
    }
);

function activateTimeline(
    source: Timeline,
    now = Date.now()
)
{
    let renewed = false;
    let timeline = source;

    for (
        let attempt = 0;
        attempt < 32
            && rolloverAt(timeline) <= now;
        attempt++
    )
    {
        const assignedAt = rolloverAt(timeline);
        const deadline = timeline.nextDeadline;
        const nextRolloverAt = Math.max(
            assignedAt + MILLISECONDS_PER_SECOND,
            deadline - MILLISECONDS_PER_SECOND
        );

        timeline = {
            assignedAt,
            deadline,
            nextDeadline: createDeadline(nextRolloverAt),
        };
        renewed = true;
    }

    if (rolloverAt(timeline) <= now)
    {
        timeline = createTimeline(now);
        renewed = true;
    }

    if (renewed)
    {
        persistTimeline(timeline);
    }

    return { renewed, timeline };
}

async function authorizeNotifications()
{
    try
    {
        if (process.env.EXPO_OS === 'android')
        {
            await Notifications.setNotificationChannelAsync(
                CHANNEL_ID,
                {
                    importance: Notifications.AndroidImportance.MAX,
                    lockscreenVisibility:
                        Notifications.AndroidNotificationVisibility.PUBLIC,
                    name: 'Countdown',
                    showBadge: true,
                    vibrationPattern: [0, 250, 250, 250],
                }
            );
        }

        let permissions = await Notifications.getPermissionsAsync();

        if (!permissions.granted && permissions.canAskAgain)
        {
            permissions = await Notifications.requestPermissionsAsync();
        }

        return permissions.granted;
    }
    catch
    {
        return false;
    }
}

function createCountdownUnits(
    deadline: number,
    now = Date.now()
): CountdownUnit[]
{
    let remainder = Math.max(
        1,
        Math.ceil((deadline - now) * .001)
    );
    const years = Math.floor(remainder * YEAR_SECONDS_INVERSE);
    remainder -= years * YEAR_SECONDS;
    const days = Math.floor(remainder * DAY_SECONDS_INVERSE);
    remainder -= days * DAY_SECONDS;
    const hours = Math.floor(remainder * HOUR_SECONDS_INVERSE);
    remainder -= hours * HOUR_SECONDS;
    const minutes = Math.floor(remainder * MINUTE_SECONDS_INVERSE);
    const seconds = remainder - minutes * MINUTE_SECONDS;
    const values = [
        { label: 'YRS' as const, value: years },
        { label: 'DAY' as const, value: days },
        { label: 'HRS' as const, value: hours },
        { label: 'MIN' as const, value: minutes },
        { label: 'SEC' as const, value: seconds },
    ];
    let leadingZero = true;

    return values.map(
        unit =>
        {
            const critical = leadingZero && unit.value === 0;
            leadingZero = critical;

            return {
                ...unit,
                critical,
                text: String(unit.value).padStart(2, '0'),
            };
        }
    );
}

function createDeadline(base: number)
{
    const days = weightedRandom(365);
    const hours = weightedRandom(24);
    const minutes = weightedRandom(60);
    const seconds = weightedRandom(60);
    const years = weightedRandom(100);
    const duration = Math.max(
        1,
        days * DAY_SECONDS
        + hours * HOUR_SECONDS
        + minutes * MINUTE_SECONDS
        + seconds
        + years * YEAR_SECONDS
    );

    return base + duration * MILLISECONDS_PER_SECOND;
}

function createTimeline(now: number): Timeline
{
    const deadline = createDeadline(now);
    const rolloverAt = Math.max(
        now + MILLISECONDS_PER_SECOND,
        deadline - MILLISECONDS_PER_SECOND
    );

    return {
        assignedAt: now,
        deadline,
        nextDeadline: createDeadline(rolloverAt),
    };
}

function enqueue(task: () => Promise<void>)
{
    scheduling = scheduling.then(task, task);

    return scheduling;
}

function getCriticalMask(units: CountdownUnit[])
{
    return units.reduce(
        (mask, unit, index) => mask | (unit.critical ? 1 << index : 0),
        0
    );
}

function appendLog(
    message: string,
    timestamp = Date.now()
)
{
    const logs = loadLogs();
    const dayKey = createLogDayKey(message, timestamp);

    if (logs.some(log =>
        createLogDayKey(log.message, log.timestamp) === dayKey))
    {
        return logs;
    }

    const nextLogs = [
        ...logs,
        {
            id: `${timestamp}.${message}`,
            message,
            timestamp,
        },
    ].slice(-MAX_LOGS);
    persistValue(LOGS_STORAGE_KEY, nextLogs);
    logListener?.(nextLogs);

    return nextLogs;
}

function createLogDayKey(
    message: string,
    timestamp: number
)
{
    const date = new Date(timestamp);

    return [
        message,
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
    ].join('.');
}

function appendThresholdLogs(
    enteredMask: number,
    units: CountdownUnit[]
)
{
    units.forEach(
        (unit, index) =>
        {
            if ((enteredMask & 1 << index) !== 0)
            {
                const messages: Record<CountdownUnit['label'], string> = {
                    DAY: 'Days Vanished',
                    HRS: 'Hours Vanished',
                    MIN: 'Minutes Vanished',
                    SEC: 'Seconds Vanished',
                    YRS: 'Years Vanished',
                };
                appendLog(messages[unit.label]);
            }
        }
    );
}

function formatLogTimestamp(timestamp: number)
{
    const date = new Date(timestamp);

    return [
        date.getFullYear(),
        date.getMonth() + 1,
        date.getDate(),
    ].join('.');
}

function isLogEntry(value: unknown): value is LogEntry
{
    if (!value || typeof value !== 'object')
    {
        return false;
    }

    const log = value as LogEntry;

    return typeof log.id === 'string'
        && typeof log.message === 'string'
        && Number.isFinite(log.timestamp);
}

function loadLogs()
{
    try
    {
        const stored = globalThis.localStorage.getItem(LOGS_STORAGE_KEY);
        const parsed: unknown = stored ? JSON.parse(stored) : [];

        if (!Array.isArray(parsed))
        {
            return [];
        }

        const days = new Set<string>();

        return parsed.filter(isLogEntry).filter(
            log =>
            {
                const key = createLogDayKey(
                    log.message,
                    log.timestamp
                );

                if (days.has(key))
                {
                    return false;
                }

                days.add(key);

                return true;
            }
        ).slice(-MAX_LOGS);
    }
    catch
    {
        return [];
    }
}

function isTimeline(value: unknown): value is Timeline
{
    if (!value || typeof value !== 'object')
    {
        return false;
    }

    const timeline = value as Timeline;

    return Number.isFinite(timeline.assignedAt)
        && Number.isFinite(timeline.deadline)
        && Number.isFinite(timeline.nextDeadline)
        && timeline.assignedAt > 0
        && timeline.deadline > 0
        && timeline.nextDeadline > 0;
}

function loadTimeline(now = Date.now())
{
    let created = false;
    let timeline: Timeline | undefined;

    try
    {
        const stored = globalThis.localStorage.getItem(STORAGE_KEY);
        const parsed: unknown = stored ? JSON.parse(stored) : undefined;

        if (isTimeline(parsed))
        {
            timeline = parsed;
        }
    }
    catch
    {
        timeline = undefined;
    }

    if (!timeline)
    {
        timeline = createTimeline(now);
        persistTimeline(timeline);
        created = true;
    }

    const active = activateTimeline(timeline, now);

    return {
        assigned: created || active.renewed,
        timeline: active.timeline,
    };
}

function millisecondsUntilTick(
    deadline: number,
    now = Date.now()
)
{
    const remaining = Math.max(1, deadline - now);
    const fraction = remaining
        - Math.floor(remaining * .001) * MILLISECONDS_PER_SECOND;

    return fraction || MILLISECONDS_PER_SECOND;
}

function persistTimeline(timeline: Timeline)
{
    try
    {
        globalThis.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(timeline)
        );
    }
    catch
    {
        return;
    }
}

function loadSettings()
{
    try
    {
        const stored = globalThis.localStorage.getItem(SETTINGS_STORAGE_KEY);
        const parsed = stored ? JSON.parse(stored) as Partial<AppSettings> : {};

        return {
            ...DEFAULT_SETTINGS,
            ...parsed,
        };
    }
    catch
    {
        return DEFAULT_SETTINGS;
    }
}

function persistValue(key: string, value: unknown)
{
    try
    {
        globalThis.localStorage.setItem(
            key,
            JSON.stringify(value)
        );
    }
    catch
    {
        return;
    }
}

async function replaceNotification(
    allowImmediate: boolean,
    date: number,
    identifier: string,
    permitted: boolean
)
{
    await Notifications.cancelScheduledNotificationAsync(identifier);
    const now = Date.now();

    if (
        !permitted
        || (
            date <= now
            && (
                !allowImmediate
                || date + IMMEDIATE_TOLERANCE_MILLISECONDS <= now
            )
        )
    )
    {
        return;
    }

    await Notifications.scheduleNotificationAsync(
        {
            content: NOTIFICATION_CONTENT,
            identifier,
            trigger: date <= now
                ? null
                : {
                    channelId: CHANNEL_ID,
                    date: new Date(date),
                    type: Notifications.SchedulableTriggerInputTypes.DATE,
                },
        }
    );
}

function rolloverAt(timeline: Timeline)
{
    return Math.max(
        timeline.assignedAt + MILLISECONDS_PER_SECOND,
        timeline.deadline - MILLISECONDS_PER_SECOND
    );
}

function scheduleEntryNotifications(
    deadline: number,
    enteredAt = Date.now(),
    immediateExpiry = false,
    onDenied?: () => void
)
{
    return enqueue(
        async () =>
        {
            try
            {
                const permitted = await authorizeNotifications();

                if (!permitted)
                {
                    onDenied?.();
                }

                await replaceNotification(
                    false,
                    enteredAt + DAY_MILLISECONDS,
                    DAILY_IDENTIFIER,
                    permitted
                );
                await replaceNotification(
                    immediateExpiry,
                    deadline - ROLLOVER_MILLISECONDS,
                    EXPIRY_IDENTIFIER,
                    permitted
                );
            }
            catch
            {
                return;
            }
        }
    );
}

function scheduleExpiryNotification(deadline: number)
{
    return enqueue(
        async () =>
        {
            try
            {
                await replaceNotification(
                    true,
                    deadline - ROLLOVER_MILLISECONDS,
                    EXPIRY_IDENTIFIER,
                    await authorizeNotifications()
                );
            }
            catch
            {
                return;
            }
        }
    );
}

function weightedRandom(range: number)
{
    const edge = range * 2 + 1;
    const index = Math.floor(
        Math.random() * range * (range + 1) * .5
    );

    return Math.floor(
        (edge - Math.sqrt(edge * edge - index * 8)) * .5
    );
}

function haptic()
{
    return Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
    ).catch(() => {});
}

function pausePlayer(player: ReturnType<typeof useAudioPlayer>)
{
    try
    {
        player.pause();
    }
    catch
    {
        return;
    }
}

function playPlayer(player: ReturnType<typeof useAudioPlayer>)
{
    try
    {
        player.loop = false;
        player.muted = false;
        player.volume = 1;
        void player.seekTo(0).then(
            () =>
            {
                try
                {
                    player.play();
                }
                catch
                {
                    return;
                }
            }
        ).catch(() => {});
    }
    catch
    {
        return;
    }
}

function initialCountdown()
{
    const loaded = loadTimeline();

    appendLog('Fate Bound', loaded.timeline.assignedAt);

    return {
        assigned: loaded.assigned,
        timeline: loaded.timeline,
        units: createCountdownUnits(loaded.timeline.deadline),
    };
}

function useCountdown(
    settings: AppSettings,
    onNotificationsDenied: () => void
)
{
    const [initial] = useState(initialCountdown);
    const [active, setActive] = useState(
        AppState.currentState === 'active'
    );
    const [audioConfigured, setAudioConfigured] = useState(false);
    const [units, setUnits] = useState(initial.units);
    const player = useAudioPlayer(SOUND, PLAYER_OPTIONS);
    const criticalMask = useRef(getCriticalMask(initial.units));
    const freshAssignment = useRef(initial.assigned);
    const timeline = useRef(initial.timeline);

    useEffect(
        () =>
        {
            let mounted = true;

            void setAudioModeAsync(
                {
                    interruptionMode: 'mixWithOthers',
                    playsInSilentMode: true,
                    shouldPlayInBackground: false,
                    shouldRouteThroughEarpiece: false,
                }
            ).then(
                () =>
                {
                    if (mounted)
                    {
                        setAudioConfigured(true);
                    }
                }
            ).catch(() => {});

            return () =>
            {
                mounted = false;
                pausePlayer(player);
            };
        },
        [player]
    );

    useEffect(
        () =>
        {
            if (
                settings.haptics
                && (initial.assigned || criticalMask.current !== 0)
            )
            {
                void haptic();
            }
        },
        [initial.assigned, settings.haptics]
    );

    useEffect(
        () =>
        {
            const subscription = AppState.addEventListener(
                'change',
                state =>
                {
                    const isActive = state === 'active';
                    setActive(isActive);

                    if (!isActive)
                    {
                        pausePlayer(player);
                    }
                }
            );

            return () => subscription.remove();
        },
        [player]
    );

    useEffect(
        () =>
        {
            if (!active)
            {
                return;
            }

            const enteredAt = Date.now();
            const activated = activateTimeline(
                timeline.current,
                enteredAt
            );
            timeline.current = activated.timeline;
            const nextUnits = createCountdownUnits(
                activated.timeline.deadline,
                enteredAt
            );
            const nextCriticalMask = getCriticalMask(nextUnits);
            appendThresholdLogs(
                nextCriticalMask & ~criticalMask.current,
                nextUnits
            );

            if (activated.renewed)
            {
                appendLog(
                    'Fate Bound',
                    activated.timeline.assignedAt
                );
            }

            if (
                settings.haptics
                && (
                activated.renewed
                || (nextCriticalMask & ~criticalMask.current) !== 0
                )
            )
            {
                void haptic();
            }

            criticalMask.current = nextCriticalMask;
            setUnits(nextUnits);
            const immediateExpiry = freshAssignment.current
                || activated.renewed;
            freshAssignment.current = false;
            if (settings.notifications)
            {
                void scheduleEntryNotifications(
                    activated.timeline.deadline,
                    enteredAt,
                    immediateExpiry,
                    onNotificationsDenied
                );
            }
        },
        [active, settings.haptics, settings.notifications]
    );

    useEffect(
        () =>
        {
            if (!active)
            {
                return;
            }

            let timeout: ReturnType<typeof setTimeout> | undefined;

            function playSound()
            {
                if (!audioConfigured || !settings.sound)
                {
                    return;
                }

                playPlayer(player);
            }

            function tick(sound: boolean)
            {
                const activated = activateTimeline(
                    timeline.current
                );
                timeline.current = activated.timeline;
                const nextUnits = createCountdownUnits(
                    activated.timeline.deadline
                );
                const nextCriticalMask = getCriticalMask(nextUnits);
                appendThresholdLogs(
                    nextCriticalMask & ~criticalMask.current,
                    nextUnits
                );

                if (activated.renewed)
                {
                    appendLog(
                        'Fate Bound',
                        activated.timeline.assignedAt
                    );
                }

                if (settings.haptics && activated.renewed)
                {
                    void haptic();
                }
                else if (
                    settings.haptics
                    &&
                    (nextCriticalMask & ~criticalMask.current) !== 0
                )
                {
                    void haptic();
                }

                criticalMask.current = nextCriticalMask;
                setUnits(nextUnits);

                if (sound)
                {
                    playSound();
                }

                if (settings.notifications && activated.renewed)
                {
                    void scheduleExpiryNotification(
                        activated.timeline.deadline
                    );
                }

                timeout = setTimeout(
                    () => tick(true),
                    millisecondsUntilTick(
                        activated.timeline.deadline
                    )
                );
            }

            tick(false);

            return () =>
            {
                if (timeout)
                {
                    clearTimeout(timeout);
                }

                pausePlayer(player);
            };
        },
        [
            active,
            audioConfigured,
            player,
            settings.haptics,
            settings.notifications,
            settings.sound,
        ]
    );

    return units;
}

function CountdownApp()
{
    const [fontLoaded] = useFonts(
        {
            Gidole: Gidole_400Regular,
        }
    );
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [logs, setLogs] = useState(loadLogs);
    const [measuredDrawerWidth, setMeasuredDrawerWidth] = useState(256);
    const [settings, setSettings] = useState(loadSettings);
    const [sharing, setSharing] = useState(false);
    const { height, width } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const drawerMeasurements = useRef<Record<string, number>>({});
    const drawerProgress = useRef(new Animated.Value(0)).current;
    const logScroll = useRef<ScrollView>(null);
    const logScrollMode = useRef<'initial' | 'new' | 'none'>('initial');
    const notificationSettingsPending = useRef(false);
    const snapshot = useRef<ScrollView>(null);
    const safeHeight = height - insets.bottom - insets.top;
    const safeWidth = width - insets.left - insets.right;
    const drawerWidth = Math.min(
        measuredDrawerWidth,
        safeWidth - 32
    );
    const units = useCountdown(settings, denyNotifications);
    const valueSize = Math.min(
        128,
        safeHeight * .125,
        safeWidth * .25
    );
    const unitSize = valueSize * .25;
    const contentAnimation = {
        transform: [
            {
                translateX: drawerProgress.interpolate(
                    {
                        inputRange: [0, 1],
                        outputRange: [0, drawerWidth],
                    }
                ),
            },
        ],
    };
    const drawerAnimation = {
        transform: [
            {
                translateX: drawerProgress.interpolate(
                    {
                        inputRange: [0, 1],
                        outputRange: [-drawerWidth, 0],
                    }
                ),
            },
        ],
    };
    const edgePanResponder = useMemo(
        () => PanResponder.create(
            {
                onMoveShouldSetPanResponder: (_, gesture) =>
                    gesture.dx > 4
                    && Math.abs(gesture.dx) > Math.abs(gesture.dy),
                onPanResponderTerminationRequest: () => false,
                onPanResponderGrant: () =>
                    drawerProgress.stopAnimation(),
                onPanResponderMove: (_, gesture) =>
                {
                    drawerProgress.setValue(
                        Math.min(
                            1,
                            Math.max(0, gesture.dx / drawerWidth)
                        )
                    );
                },
                onPanResponderRelease: (_, gesture) =>
                {
                    const open = gesture.dx > drawerWidth * .25
                        || gesture.vx > .5;
                    setDrawer(open, open);
                },
                onPanResponderTerminate: () => setDrawer(false, false),
                onStartShouldSetPanResponder: () => true,
            }
        ),
        [drawerProgress, drawerWidth, settings.haptics]
    );
    const closePanResponder = useMemo(
        () => PanResponder.create(
            {
                onMoveShouldSetPanResponder: (_, gesture) =>
                    gesture.dx < -4
                    && Math.abs(gesture.dx) > Math.abs(gesture.dy),
                onPanResponderTerminationRequest: () => false,
                onPanResponderGrant: () =>
                    drawerProgress.stopAnimation(),
                onPanResponderMove: (_, gesture) =>
                {
                    drawerProgress.setValue(
                        Math.min(
                            1,
                            Math.max(
                                0,
                                1 + gesture.dx / drawerWidth
                            )
                        )
                    );
                },
                onPanResponderRelease: (_, gesture) =>
                {
                    const close = Math.abs(gesture.dx) < 4
                        || (
                        gesture.dx < -drawerWidth * .25
                        || gesture.vx < -.5
                        );
                    setDrawer(!close, close);
                },
                onPanResponderTerminate: () => setDrawer(true, false),
                onStartShouldSetPanResponder: () => true,
            }
        ),
        [drawerProgress, drawerWidth, settings.haptics]
    );

    function selectionHaptic()
    {
        void Haptics.selectionAsync().catch(() => {});
    }

    function measureDrawer(
        key: string,
        width: number
    )
    {
        drawerMeasurements.current[key] = width;
        const measured = Math.max(
            128,
            ...Object.values(drawerMeasurements.current)
        );
        setMeasuredDrawerWidth(measured);
    }

    function setDrawer(
        open: boolean,
        feedback = true
    )
    {
        if (feedback && settings.haptics)
        {
            selectionHaptic();
        }

        if (open)
        {
            const nextLogs = loadLogs();
            const currentLast = logs.at(-1)?.id;
            const nextLast = nextLogs.at(-1)?.id;

            if (currentLast !== nextLast)
            {
                logScrollMode.current = 'new';
            }

            setLogs(nextLogs);
        }

        setDrawerOpen(open);
        Animated.timing(
            drawerProgress,
            {
                duration: DRAWER_ANIMATION_MILLISECONDS,
                toValue: open ? 1 : 0,
                useNativeDriver: true,
            }
        ).start();
    }

    function recordLog(
        message: string,
        timestamp = Date.now()
    )
    {
        appendLog(message, timestamp);
    }

    function denyNotifications()
    {
        syncNotifications(false);
    }

    async function requestNotifications()
    {
        if (await authorizeNotifications())
        {
            return true;
        }

        const permissions = await Notifications.getPermissionsAsync();

        if (!permissions.canAskAgain)
        {
            notificationSettingsPending.current = true;
            await Linking.openSettings();
        }

        return false;
    }

    function syncNotifications(value: boolean)
    {
        setSettings(
            current =>
            {
                if (current.notifications === value)
                {
                    return current;
                }

                const nextSettings = {
                    ...current,
                    notifications: value,
                };
                persistValue(SETTINGS_STORAGE_KEY, nextSettings);
                recordLog(
                    value
                        ? 'Alerts Awakened'
                        : 'Alerts Silenced'
                );

                if (!value)
                {
                    void Notifications
                        .cancelAllScheduledNotificationsAsync();
                }

                return nextSettings;
            }
        );
    }

    async function shareSnapshot()
    {
        if (sharing)
        {
            return;
        }

        if (settings.haptics)
        {
            selectionHaptic();
        }

        setSharing(true);

        try
        {
            if (!await Sharing.isAvailableAsync() || !snapshot.current)
            {
                Alert.alert(
                    'Sharing Unavailable',
                    'Native sharing is not available on this device.'
                );

                return;
            }

            const uri = await captureRef(
                snapshot,
                {
                    format: 'png',
                    quality: 1,
                    result: 'tmpfile',
                }
            );
            recordLog('Fate Captured');
            await Sharing.shareAsync(
                uri,
                {
                    mimeType: 'image/png',
                    UTI: 'public.png',
                }
            );
        }
        catch
        {
            Alert.alert(
                'Unable To Share',
                'The snapshot could not be created.'
            );
        }
        finally
        {
            setSharing(false);
        }
    }

    async function updateSetting(
        key: keyof AppSettings,
        value: boolean
    )
    {
        if (
            key === 'haptics'
                ? value
                : settings.haptics
        )
        {
            selectionHaptic();
        }

        const resolvedValue = key === 'notifications' && value
            ? await requestNotifications()
            : value;

        if (resolvedValue === settings[key])
        {
            return;
        }

        const nextSettings = {
            ...settings,
            [key]: resolvedValue,
        };
        setSettings(nextSettings);
        persistValue(SETTINGS_STORAGE_KEY, nextSettings);
        const messages: Record<keyof AppSettings, string> = {
            haptics: `Vibration ${resolvedValue
                ? 'Awakened'
                : 'Silenced'}`,
            notifications: `Alerts ${resolvedValue
                ? 'Awakened'
                : 'Silenced'}`,
            sound: `Sound ${resolvedValue
                ? 'Awakened'
                : 'Silenced'}`,
        };
        recordLog(messages[key]);

        if (key === 'notifications' && !resolvedValue)
        {
            void Notifications.cancelAllScheduledNotificationsAsync()
                .catch(() => {});
        }
    }

    useEffect(
        () =>
        {
            logListener = nextLogs =>
            {
                logScrollMode.current = 'new';
                setLogs(nextLogs);
            };

            return () =>
            {
                logListener = undefined;
            };
        },
        []
    );

    useEffect(
        () =>
        {
            const subscription = AppState.addEventListener(
                'change',
                state =>
                {
                    if (
                        state !== 'active'
                        || (
                            !settings.notifications
                            && !notificationSettingsPending.current
                        )
                    )
                    {
                        return;
                    }

                    void Notifications.getPermissionsAsync().then(
                        permissions =>
                        {
                            const pending =
                                notificationSettingsPending.current;
                            notificationSettingsPending.current = false;

                            if (pending || settings.notifications)
                            {
                                syncNotifications(permissions.granted);
                            }
                        }
                    ).catch(() => {});
                }
            );

            return () => subscription.remove();
        },
        [settings.notifications]
    );

    useEffect(
        () =>
        {
            if (logScrollMode.current !== 'new')
            {
                return;
            }

            const frame = requestAnimationFrame(
                () =>
                {
                    logScroll.current?.scrollToEnd(
                        {
                            animated: true,
                        }
                    );
                    logScrollMode.current = 'none';
                }
            );

            return () => cancelAnimationFrame(frame);
        },
        [logs]
    );

    useEffect(
        () =>
        {
            const today = new Date();
            const observed = loadLogs().some(
                log =>
                {
                    const date = new Date(log.timestamp);

                    return log.message === 'Fate Unveiled'
                        && date.getFullYear() === today.getFullYear()
                        && date.getMonth() === today.getMonth()
                        && date.getDate() === today.getDate();
                }
            );

            if (!observed)
            {
                recordLog('Fate Unveiled');
            }

        },
        []
    );

    useEffect(
        () =>
        {
            if (fontLoaded)
            {
                void SplashScreen.hideAsync().catch(() => {});
            }
        },
        [fontLoaded]
    );

    useEffect(
        () =>
        {
            if (!drawerOpen)
            {
                return;
            }

            const subscription = BackHandler.addEventListener(
                'hardwareBackPress',
                () =>
                {
                    setDrawer(false);

                    return true;
                }
            );

            return () => subscription.remove();
        },
        [drawerOpen, settings.haptics]
    );

    if (!fontLoaded)
    {
        return null;
    }

    return (
        <>
            <NavigationBar hidden style="dark" />
            <ScreenContainer style={styles.screen}>
                <Screen
                    activityState={2}
                    homeIndicatorHidden
                    statusBarHidden
                    style={styles.screen}
                >
                    <View style={styles.app}>
                        <Animated.View
                            accessibilityElementsHidden={!drawerOpen}
                            importantForAccessibility={drawerOpen
                                ? 'yes'
                                : 'no-hide-descendants'}
                            style={[
                                styles.drawer,
                                {
                                    width: drawerWidth,
                                },
                                drawerAnimation,
                            ]}
                        >
                            <View
                                style={[
                                    styles.drawerContent,
                                    {
                                        paddingBottom:
                                            insets.bottom + 16,
                                        paddingTop: insets.top + 16,
                                    },
                                ]}
                            >
                                <Text
                                    onTextLayout={event => measureDrawer(
                                        'title',
                                        (event.nativeEvent.lines[0]?.width
                                            || 0) + 16
                                    )}
                                    style={styles.drawerTitle}
                                >
                                    Countdown
                                </Text>
                                <View>
                                    <SettingRow
                                        accessibilityLabel={
                                            settings.sound
                                                ? 'Mute Heartbeat Sound'
                                                : 'Enable Heartbeat Sound'
                                        }
                                        icon={settings.sound
                                            ? 'volume-high-outline'
                                            : 'volume-mute-outline'}
                                        label="Sound"
                                        onMeasure={value => measureDrawer(
                                            'sound',
                                            value + 128
                                        )}
                                        onValueChange={value =>
                                            updateSetting('sound', value)}
                                        value={settings.sound}
                                    />
                                    <SettingRow
                                        accessibilityLabel={
                                            settings.haptics
                                                ? 'Disable Vibration'
                                                : 'Enable Vibration'
                                        }
                                        materialIcon={settings.haptics
                                            ? 'vibrate'
                                            : 'vibrate-off'}
                                        label="Vibration"
                                        onMeasure={value => measureDrawer(
                                            'vibration',
                                            value + 128
                                        )}
                                        onValueChange={value =>
                                            updateSetting('haptics', value)}
                                        value={settings.haptics}
                                    />
                                    <SettingRow
                                        accessibilityLabel={
                                            settings.notifications
                                                ? 'Disable Notifications'
                                                : 'Enable Notifications'
                                        }
                                        icon={settings.notifications
                                            ? 'notifications-outline'
                                            : 'notifications-off-outline'}
                                        label="Notification"
                                        onMeasure={value => measureDrawer(
                                            'notification',
                                            value + 128
                                        )}
                                        onValueChange={value =>
                                            updateSetting(
                                                'notifications',
                                                value
                                            )}
                                        value={settings.notifications}
                                    />
                                </View>
                                <View style={styles.logSection}>
                                    <ScrollView
                                        onContentSizeChange={() =>
                                        {
                                            if (logScrollMode.current !== 'none')
                                            {
                                                logScroll.current?.scrollToEnd(
                                                    {
                                                        animated:
                                                            logScrollMode.current
                                                            === 'new',
                                                    }
                                                );
                                                logScrollMode.current = 'none';
                                            }
                                        }}
                                        ref={logScroll}
                                        showsVerticalScrollIndicator={false}
                                    >
                                        {logs.map(
                                            log => (
                                                <View
                                                    key={log.id}
                                                    style={styles.logRow}
                                                >
                                                    <Text
                                                        style={styles.logMessage}
                                                    >
                                                        {log.message}
                                                    </Text>
                                                    <Text
                                                        style={
                                                            styles.logTimestamp
                                                        }
                                                    >
                                                        {formatLogTimestamp(
                                                            log.timestamp
                                                        )}
                                                    </Text>
                                                </View>
                                            )
                                        )}
                                    </ScrollView>
                                </View>
                                <View>
                                    <View>
                                        {LINKS.map(
                                            link => (
                                                <LinkRow
                                                    icon={link.icon}
                                                    key={link.label}
                                                    label={link.label}
                                                    onMeasure={value =>
                                                        measureDrawer(
                                                            link.label,
                                                            value + 128
                                                        )}
                                                    onPress={() =>
                                                    {
                                                        if (settings.haptics)
                                                        {
                                                            selectionHaptic();
                                                        }

                                                        void Linking.openURL(
                                                            link.url
                                                        ).catch(() => {});
                                                    }}
                                                />
                                            )
                                        )}
                                    </View>
                                    <Text style={styles.version}>
                                        {appConfig.expo.version}
                                    </Text>
                                </View>
                            </View>
                        </Animated.View>
                        <Animated.View
                            style={[
                                styles.content,
                                contentAnimation,
                            ]}
                        >
                            <ScrollView
                                bounces={false}
                                collapsable={false}
                                contentContainerStyle={[
                                    styles.countdownContainer,
                                    {
                                        paddingBottom: insets.bottom,
                                        paddingLeft: insets.left + 32,
                                        paddingRight: insets.right + 32,
                                        paddingTop: insets.top,
                                    },
                                ]}
                                contentInsetAdjustmentBehavior="never"
                                overScrollMode="never"
                                ref={snapshot}
                                showsVerticalScrollIndicator={false}
                            >
                                <View>
                                    {units.map(
                                        unit =>
                                        {
                                            const color = unit.critical
                                                ? '#FF0000'
                                                : '#FFFFFF';

                                            return (
                                                <View
                                                    key={unit.label}
                                                    style={styles.row}
                                                >
                                                    <Text
                                                        allowFontScaling={
                                                            false
                                                        }
                                                        style={{
                                                            color,
                                                            fontFamily:
                                                                'Gidole',
                                                            fontSize:
                                                                valueSize,
                                                            fontVariant: [
                                                                'tabular-nums',
                                                            ],
                                                            lineHeight:
                                                                valueSize,
                                                            textAlign:
                                                                'right',
                                                            width:
                                                                valueSize
                                                                * 2,
                                                        }}
                                                    >
                                                        {unit.text}
                                                    </Text>
                                                    <Text
                                                        allowFontScaling={
                                                            false
                                                        }
                                                        style={{
                                                            color,
                                                            fontFamily:
                                                                'Gidole',
                                                            fontSize:
                                                                unitSize,
                                                            lineHeight:
                                                                valueSize,
                                                            textAlign: 'left',
                                                            width:
                                                                valueSize,
                                                        }}
                                                    >
                                                        {unit.label}
                                                    </Text>
                                                </View>
                                            );
                                        }
                                    )}
                                </View>
                            </ScrollView>
                            <Pressable
                                accessibilityLabel={drawerOpen
                                    ? 'Close Menu'
                                    : 'Open Menu'}
                                hitSlop={16}
                                onPress={() => setDrawer(!drawerOpen)}
                                style={[
                                    styles.menuButton,
                                    {
                                        left: insets.left + 8,
                                        top: insets.top + 8,
                                    },
                                ]}
                            >
                                <Ionicons
                                    color="#FFFFFF"
                                    name="menu-outline"
                                    size={32}
                                />
                            </Pressable>
                            <Pressable
                                accessibilityLabel="Share Snapshot"
                                disabled={sharing}
                                hitSlop={16}
                                onPress={() => void shareSnapshot()}
                                style={[
                                    styles.shareButton,
                                    {
                                        right: insets.right + 8,
                                        top: insets.top + 8,
                                    },
                                ]}
                            >
                                <Ionicons
                                    color="#FFFFFF"
                                    name="share-outline"
                                    size={32}
                                />
                            </Pressable>
                            {!drawerOpen && (
                                <View
                                    {...edgePanResponder.panHandlers}
                                    style={[
                                        styles.edgeGesture,
                                        {
                                            width: Math.max(
                                                32,
                                                insets.left + 32
                                            ),
                                        },
                                    ]}
                                />
                            )}
                            {drawerOpen && (
                                <Pressable
                                    {...closePanResponder.panHandlers}
                                    accessibilityLabel="Close Menu"
                                    onPress={() => setDrawer(false)}
                                    style={styles.contentOverlay}
                                />
                            )}
                        </Animated.View>
                    </View>
                </Screen>
            </ScreenContainer>
        </>
    );
}

type ErrorBoundaryState = {
    failed: boolean;
};

class ErrorBoundary extends Component<
    { children: ReactNode },
    ErrorBoundaryState
>
{
    state: ErrorBoundaryState = {
        failed: false,
    };

    static getDerivedStateFromError(): ErrorBoundaryState
    {
        return {
            failed: true,
        };
    }

    componentDidCatch(
        _error: Error,
        _info: ErrorInfo
    )
    {
        void SplashScreen.hideAsync().catch(() => {});
    }

    render()
    {
        if (this.state.failed)
        {
            return <View style={styles.screen} />;
        }

        return this.props.children;
    }
}

export default function App()
{
    return (
        <ErrorBoundary>
            <SafeAreaProvider>
                <CountdownApp />
            </SafeAreaProvider>
        </ErrorBoundary>
    );
}

function LinkRow(
    {
        icon,
        label,
        onMeasure,
        onPress,
    }: {
        icon: keyof typeof Ionicons.glyphMap;
        label: string;
        onMeasure: (width: number) => void;
        onPress: () => void;
    }
)
{
    return (
        <Pressable
            accessibilityRole="link"
            onPress={onPress}
            style={styles.linkRow}
        >
            <Ionicons
                color="#FFFFFF"
                name={icon}
                size={32}
            />
            <Text
                onTextLayout={event => onMeasure(
                    event.nativeEvent.lines[0]?.width || 0
                )}
                style={styles.linkLabel}
            >
                {label}
            </Text>
            <Ionicons
                color="#FFFFFF"
                name="open-outline"
                size={16}
            />
        </Pressable>
    );
}

function SettingRow(
    {
        accessibilityLabel,
        icon,
        label,
        materialIcon,
        onMeasure,
        onValueChange,
        value,
    }: {
        accessibilityLabel: string;
        icon?: keyof typeof Ionicons.glyphMap;
        label: string;
        materialIcon?: keyof typeof MaterialCommunityIcons.glyphMap;
        onMeasure: (width: number) => void;
        onValueChange: (value: boolean) => void;
        value: boolean;
    }
)
{
    return (
        <View style={styles.settingRow}>
            {icon && (
                <Ionicons
                    color="#FFFFFF"
                    name={icon}
                    size={32}
                />
            )}
            {materialIcon && (
                <MaterialCommunityIcons
                    color="#FFFFFF"
                    name={materialIcon}
                    size={32}
                />
            )}
            <Text
                onTextLayout={event => onMeasure(
                    event.nativeEvent.lines[0]?.width || 0
                )}
                style={styles.settingLabel}
            >
                {label}
            </Text>
            <View style={styles.switchContainer}>
                <Switch
                    accessibilityLabel={accessibilityLabel}
                    ios_backgroundColor="#000000"
                    onValueChange={onValueChange}
                    thumbColor="#FFFFFF"
                    value={value}
                />
            </View>
        </View>
    );
}

const styles = StyleSheet.create(
    {
        app: {
            backgroundColor: '#000000',
            flex: 1,
            overflow: 'hidden',
        },
        content: {
            backgroundColor: '#000000',
            bottom: 0,
            left: 0,
            position: 'absolute',
            right: 0,
            top: 0,
        },
        contentOverlay: {
            bottom: 0,
            left: 0,
            position: 'absolute',
            right: 0,
            top: 0,
        },
        countdownContainer: {
            alignItems: 'center',
            backgroundColor: '#000000',
            flexGrow: 1,
            justifyContent: 'center',
            minHeight: '100%',
        },
        drawer: {
            backgroundColor: '#000000',
            bottom: 0,
            left: 0,
            position: 'absolute',
            top: 0,
        },
        drawerContent: {
            flex: 1,
            paddingHorizontal: 8,
        },
        drawerTitle: {
            color: '#FFFFFF',
            fontFamily: 'Gidole',
            fontSize: 32,
            lineHeight: 64,
        },
        linkLabel: {
            color: '#FFFFFF',
            flex: 1,
            fontFamily: 'Gidole',
            fontSize: 16,
        },
        linkRow: {
            alignItems: 'center',
            flexDirection: 'row',
            gap: 8,
            minHeight: 64,
        },
        edgeGesture: {
            bottom: 0,
            left: 0,
            position: 'absolute',
            top: 0,
            zIndex: 1,
        },
        logMessage: {
            color: '#FFFFFF',
            flex: 1,
            fontFamily: 'Gidole',
            fontSize: 16,
        },
        logRow: {
            alignItems: 'baseline',
            flexDirection: 'row',
            paddingVertical: 2,
        },
        logSection: {
            flex: 1,
            minHeight: 64,
            overflow: 'hidden',
        },
        logTimestamp: {
            color: '#FFFFFF',
            fontFamily: 'Gidole',
            fontSize: 16,
            textAlign: 'right',
        },
        menuButton: {
            alignItems: 'center',
            height: 64,
            justifyContent: 'center',
            position: 'absolute',
            width: 64,
            zIndex: 2,
        },
        row: {
            alignItems: 'baseline',
            flexDirection: 'row',
            justifyContent: 'center',
        },
        shareButton: {
            alignItems: 'center',
            height: 64,
            justifyContent: 'center',
            position: 'absolute',
            width: 64,
            zIndex: 2,
        },
        screen: {
            backgroundColor: '#000000',
            flex: 1,
        },
        settingRow: {
            alignItems: 'center',
            flexDirection: 'row',
            gap: 8,
            minHeight: 64,
        },
        settingLabel: {
            color: '#FFFFFF',
            flex: 1,
            fontFamily: 'Gidole',
            fontSize: 16,
        },
        switchContainer: {
            alignItems: 'center',
            alignSelf: 'stretch',
            justifyContent: 'center',
        },
        version: {
            color: '#FFFFFF',
            fontFamily: 'Gidole',
            fontSize: 8,
            textAlign: 'center',
        },
    }
);
