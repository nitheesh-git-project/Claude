import SettingRows from "@/components/admin/SettingRows";

/** Settings -> The website -> Public pages: how fast the three home page steps turn. */
export default function HomePageWalkthroughForm({ seconds }: { seconds: number }) {
  return (
    <SettingRows
      testId="home-walkthrough-settings"
      rows={[
        {
          settingKey: "journey_step_seconds",
          title: "Move to the next step after",
          label: "Seconds each home page step holds",
          help: "The three “Booking to recovery” steps. 2 to 60. 0 stops them turning by themselves.",
          value: seconds,
          unit: "seconds",
          max: 60,
        },
      ]}
    />
  );
}
