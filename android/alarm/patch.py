from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET

root = Path(sys.argv[1])
preview = sys.argv[2] == 'preview'
source = root / 'smali/io/focusroom/app/FocusActivity.smali'
smali = source.read_text()
bridge_at = smali.index('    invoke-virtual {v1}, Ljava/lang/String;->hashCode()I', smali.index('.method private dispatch('))
smali = smali[:bridge_at] + '''    invoke-static {v1}, Lio/focusroom/app/FirebaseBridge;->handles(Ljava/lang/String;)Z
    move-result v2
    if-eqz v2, :legacy_dispatch
    invoke-static {v0, v1, v11}, Lio/focusroom/app/FirebaseBridge;->dispatch(Landroid/content/Context;Ljava/lang/String;Lorg/json/JSONArray;)Ljava/lang/Object;
    move-result-object v2
    invoke-direct {v0, v10, v2}, Lio/focusroom/app/FocusActivity;->reply(Ljava/lang/String;Ljava/lang/Object;)V
    return-void
    :legacy_dispatch
''' + smali[bridge_at:]



def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Unexpected APK build, expected one match for ' + old[:80])
    return text.replace(old, new, 1)


start = smali.index('    :pswitch_5\n', smali.index('.method private dispatch('))
end = smali.index('    .line 245\n', start)
if 'Lio/focusroom/app/TimerReceiver;->configure(' not in smali[start:end]:
    raise ValueError('Expected the original timer update bridge')
smali = smali[:start] + '''    :pswitch_5
    invoke-static {v0, v11}, Lio/focusroom/app/TimerReceiver;->configure(Landroid/content/Context;Lorg/json/JSONArray;)V

''' + smali[end:]
start = smali.index('.method synthetic lambda$dispatch$4$')
end = smali.index('.end method', start)
if 'Lio/focusroom/app/TimerReceiver;->notify(' not in smali[start:end]:
    raise ValueError('Expected the original timer notification bridge')
smali = smali[:start] + '''.method synthetic lambda$dispatch$4$io-focusroom-app-FocusActivity(Ljava/lang/String;Lorg/json/JSONArray;)V
    .locals 1
    iget-boolean v0, p0, Lio/focusroom/app/FocusActivity;->inFront:Z
    invoke-static {p0, p2, v0}, Lio/focusroom/app/TimerReceiver;->notifyFromRenderer(Landroid/content/Context;Lorg/json/JSONArray;Z)Z
    move-result v0
    invoke-static {v0}, Ljava/lang/Boolean;->valueOf(Z)Ljava/lang/Boolean;
    move-result-object v0
    invoke-direct {p0, p1, v0}, Lio/focusroom/app/FocusActivity;->reply(Ljava/lang/String;Ljava/lang/Object;)V
    return-void
''' + smali[end:]
if preview:
    smali = replace_once(smali, '    .line 292\n    iget-object v1, p0, Lio/focusroom/app/FocusActivity;->settings:', '''    const-string v1, "alarm-preview-"
    invoke-virtual {v1, v0}, Ljava/lang/String;->concat(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0

    .line 292
    iget-object v1, p0, Lio/focusroom/app/FocusActivity;->settings:''')
source.write_text(smali)

app = root / 'assets/ui/app.mjs'
js = app.read_text()
js = replace_once(js, '    settings.reminder, settings.reminderMinutes, settings.notifications];',
    '''    settings.reminder, settings.reminderMinutes, settings.notifications,
    settings.alarm, settings.alarmVolume, settings.repeats];''')
js = replace_once(js, '''  if (state.settings.notifications && native) {
    void native.notify(timer.mode === 'focus' ? 'Focus round complete' : 'Break complete',
      timer.mode === 'focus' ? modes[next] + ' is ready.' : 'Your next focus round is ready.',
      timer.id + ':finish').catch(() => {});
  }
  toast(timer.mode === 'focus' ? 'Focus round complete' : 'Break complete');
  playAlarm(state.settings.alarm, state.settings.alarmVolume, state.settings.repeats);''',
    '''  const heading = timer.mode === 'focus' ? 'Focus round complete' : 'Break complete';
  const message = timer.mode === 'focus' ? modes[next] + ' is ready.' : 'Your next focus round is ready.';
  const sound = [state.settings.alarm, state.settings.alarmVolume, state.settings.repeats];
  if (mobile) {
    void native.notify(heading, message, timer.id + ':finish', ...sound, state.settings.notifications).catch(() => {});
  } else {
    if (state.settings.notifications && native) void native.notify(heading, message, timer.id + ':finish').catch(() => {});
    playAlarm(...sound);
  }
  toast(heading);''')
app.write_text(js)
bridge = root / 'assets/ui/android-bridge.js'
bridge.write_text(replace_once(bridge.read_text(), "notify: (title, body, key) => call('timer.notify', title, body, key),",
    "notify: (...alert) => call('timer.notify', ...alert),"))

manifest = root / 'AndroidManifest.xml'
android = '{http://schemas.android.com/apk/res/android}'
ET.register_namespace('android', 'http://schemas.android.com/apk/res/android')
tree = ET.parse(manifest)
manifest_root = tree.getroot()
manifest_root.insert(0, ET.Element('uses-permission', {android + 'name': 'android.permission.WAKE_LOCK'}))
if preview:
    package = manifest_root.get('package')
    manifest_root.set('package', 'io.focusroom.firebase')
    application = manifest_root.find('application')
    application.set(android + 'label', 'Focus')
    for component in application:
        name = component.get(android + 'name')
        if name and name.startswith('.'):
            component.set(android + 'name', package + name)
    application.find('activity/intent-filter/data').set(android + 'pathPrefix', '/alarm-preview-')
tree.write(manifest, encoding='utf-8', xml_declaration=True)
yml = root / 'apktool.yml'
config = replace_once(yml.read_text(), '  versionCode: 3\n  versionName: 1.2.0',
    '  versionCode: 5\n  versionName: 1.4.0')
yml.write_text(config + ''.join('\n- assets/alarm/' + name + '.wav' for name in ['bell', 'bird', 'digital', 'kitchen', 'wood']) + '\n')
