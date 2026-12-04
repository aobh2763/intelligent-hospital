# Sound effects

The game plays recorded sound files from this folder. The cues, their files,
volumes and patterns are set in `../js/sound.js` (`CUES`). A cue whose `file`
is `null` stays silent: to turn one on, add the file here and put its name in
that cue.

| File | Plays when |
| --- | --- |
| `siren.ogg` | an ambulance brings a patient in |
| `desk-bell.ogg` | the triage desk admits a patient; twice ("ding-dong") before a scripted event |
| `door.ogg` | a patient is discharged |
| `pager.ogg` | a doctor or nurse is assigned |
| `stamp.ogg` | a bed is reserved |
| `rolling.ogg` | equipment is wheeled to a patient (faster, shorter); a patient is wheeled to a bed (slower) |
| `monitor-beep.ogg` | monitoring starts (played as three heartbeats) |
| `evaluate.ogg` | an urgent evaluation or a re-evaluation |
| `tick.ogg` | each stage of the agent's decision lights up; button clicks |
| `monitor-alarm.ogg` | a patient's vital signs get worse (first 1.8 s) |
| `buzzer.ogg` | an urgent patient cannot be served |
| `power-down.ogg` | a bed, staff member or device goes out of service |
| `power-up.ogg` | it comes back into service |
| `success.ogg` | the plan is complete |
| `ambience.ogg` | optional background loop, turned on in the Simulation menu |

Keep new files short (under 2 seconds, except `siren` and `ambience`) and
check their licence. Add a credit below for anything that needs one. To use
another format, change the extension in `CUES`.

## Credits

Files are renamed but otherwise unchanged; volume, speed and length are set in
`../js/sound.js`.

| File here | Original | Author and source | Licence |
| --- | --- | --- | --- |
| `siren.ogg` | `AmbulanceSound1.wav` (Commons' Ogg version) | Demircimehmed, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:AmbulanceSound1.wav) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `door.ogg` | `Close door (Gravity Sound).wav` (Commons' Ogg version) | Gravity Sound, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Close_door_(Gravity_Sound).wav) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `rolling.ogg` | `rolling.ogg` from "30 CC0 SFX loops" | rubberduck, [OpenGameArt](https://opengameart.org/content/30-cc0-sfx-loops) | CC0 |
| `ambience.ogg` | `ambient_01.ogg` from "30 CC0 SFX loops" | rubberduck, [OpenGameArt](https://opengameart.org/content/30-cc0-sfx-loops) | CC0 |
| `desk-bell.ogg` | `bell.oga`, freedesktop sound theme | Dr. Richard Boulanger et al. (Berklee, archive.org/details/Berklee44v12) | CC BY 3.0 |
| `success.ogg` | `complete.oga`, freedesktop sound theme | Dr. Richard Boulanger et al. (Berklee, archive.org/details/Berklee44v11) | CC BY 3.0 |
| `stamp.ogg` | `camera-shutter.oga`, freedesktop sound theme | freesound user horsthorstensen | CC BY-SA |
| `tick.ogg` | `audio-volume-change.oga`, freedesktop sound theme | Lucas McCallister | CC BY-SA |
| `monitor-alarm.ogg` | `alarm-clock-elapsed.oga`, freedesktop sound theme | Tim / corsica_s | CC BY-SA |
| `pager.ogg` | `message.oga`, freedesktop sound theme | Ivica Bukvic ("Borealis" sound theme) | CC BY-SA |
| `monitor-beep.ogg` | `dialog-information.oga`, freedesktop sound theme | Ivica Bukvic | CC BY-SA |
| `buzzer.ogg` | `dialog-warning.oga`, freedesktop sound theme | Ivica Bukvic | CC BY-SA |
| `evaluate.ogg` | `device-added.oga`, freedesktop sound theme | Ivica Bukvic | CC BY-SA |
| `power-up.ogg` | `power-plug.oga`, freedesktop sound theme | Ivica Bukvic | CC BY-SA |
| `power-down.ogg` | `power-unplug.oga`, freedesktop sound theme | Ivica Bukvic | CC BY-SA |
