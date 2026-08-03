import 'expo-sqlite/localStorage/install';

import {
    Gidole_400Regular,
    useFonts,
} from '@expo-google-fonts/gidole';
import {
    setAudioModeAsync,
    useAudioPlayer,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { NavigationBar } from 'expo-navigation-bar';
import * as Notifications from 'expo-notifications';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import {
    AppState,
    ScrollView,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';
import { Screen, ScreenContainer } from 'react-native-screens';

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

const CHANNEL_ID = 'countdown';
const DAILY_IDENTIFIER = 'countdown-24-hour';
const DAY_MILLISECONDS = 86400000;
const DAY_SECONDS = 86400;
const DAY_SECONDS_INVERSE = .000011574074074074073;
const EXPIRY_IDENTIFIER = 'countdown-expiry';
const HOUR_SECONDS = 3600;
const HOUR_SECONDS_INVERSE = .0002777777777777778;
const IMMEDIATE_TOLERANCE_MILLISECONDS = 1000;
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
const SOUND = process.env.EXPO_OS === 'android'
    ? { uri: 'sound' }
    : sound;
const STORAGE_KEY = 'countdown.timeline';
const YEAR_SECONDS = 31536000;
const YEAR_SECONDS_INVERSE = 3.1709791983764586e-8;
let scheduling = Promise.resolve();

void SplashScreen.preventAutoHideAsync();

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
    immediateExpiry = false
)
{
    return enqueue(
        async () =>
        {
            try
            {
                const permitted = await authorizeNotifications();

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

function initialCountdown()
{
    const loaded = loadTimeline();

    return {
        assigned: loaded.assigned,
        timeline: loaded.timeline,
        units: createCountdownUnits(loaded.timeline.deadline),
    };
}

function useCountdown()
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
            ).catch(() => {}).then(
                () =>
                {
                    if (mounted)
                    {
                        setAudioConfigured(true);
                    }
                }
            );

            return () =>
            {
                mounted = false;
                player.pause();
            };
        },
        [player]
    );

    useEffect(
        () =>
        {
            if (initial.assigned || criticalMask.current !== 0)
            {
                void haptic();
            }
        },
        [initial.assigned]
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
                        player.pause();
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

            if (
                activated.renewed
                || (nextCriticalMask & ~criticalMask.current) !== 0
            )
            {
                void haptic();
            }

            criticalMask.current = nextCriticalMask;
            setUnits(nextUnits);
            const immediateExpiry = freshAssignment.current
                || activated.renewed;
            freshAssignment.current = false;
            void scheduleEntryNotifications(
                activated.timeline.deadline,
                enteredAt,
                immediateExpiry
            );
        },
        [active]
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
                if (!audioConfigured)
                {
                    return;
                }

                player.loop = false;
                player.muted = false;
                player.volume = 1;
                void player.seekTo(0).then(
                    () => player.play()
                ).catch(() => {});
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

                if (activated.renewed)
                {
                    void haptic();
                }
                else if (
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

                if (activated.renewed)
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

                player.pause();
            };
        },
        [active, audioConfigured, player]
    );

    return units;
}

export default function App()
{
    const [fontLoaded] = useFonts(
        {
            Gidole: Gidole_400Regular,
        }
    );
    const { height, width } = useWindowDimensions();
    const units = useCountdown();
    const valueSize = Math.min(
        160,
        height * .112,
        width * .26
    );
    const unitSize = valueSize * .26;

    useEffect(
        () =>
        {
            void ScreenOrientation.lockAsync(
                ScreenOrientation.OrientationLock.PORTRAIT
            ).catch(() => {});
        },
        []
    );

    useEffect(
        () =>
        {
            if (fontLoaded)
            {
                void SplashScreen.hideAsync();
            }
        },
        [fontLoaded]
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
                    <ScrollView
                        bounces={false}
                        contentContainerStyle={styles.container}
                        contentInsetAdjustmentBehavior="never"
                        overScrollMode="never"
                        showsVerticalScrollIndicator={false}
                        style={styles.screen}
                    >
                        <View style={{ gap: valueSize * .025 }}>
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
                                                allowFontScaling={false}
                                                style={{
                                                    color,
                                                    fontFamily: 'Gidole',
                                                    fontSize: valueSize,
                                                    fontVariant: [
                                                        'tabular-nums',
                                                    ],
                                                    lineHeight:
                                                        valueSize * 1.02,
                                                    textAlign: 'right',
                                                    width: valueSize * 1.9,
                                                }}
                                            >
                                                {unit.text}
                                            </Text>
                                            <Text
                                                allowFontScaling={false}
                                                style={{
                                                    color,
                                                    fontFamily: 'Gidole',
                                                    fontSize: unitSize,
                                                    lineHeight:
                                                        valueSize * 1.02,
                                                    textAlign: 'left',
                                                    width: valueSize * .88,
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
                </Screen>
            </ScreenContainer>
        </>
    );
}

const styles = StyleSheet.create(
    {
        container: {
            alignItems: 'center',
            backgroundColor: '#000000',
            flexGrow: 1,
            justifyContent: 'center',
            minHeight: '100%',
            paddingHorizontal: 24,
            paddingVertical: 16,
        },
        row: {
            alignItems: 'baseline',
            flexDirection: 'row',
            justifyContent: 'center',
        },
        screen: {
            backgroundColor: '#000000',
            flex: 1,
        },
    }
);
