import { QuickQClient } from '../src/client';

async function main() {
  const client = new QuickQClient({
    host: '192.168.200.1',
    port: 9999,
    password: '',
    autoReconnect: true,
    reconnectInterval: 5000,
    timeout: 10000,
    heartbeatInterval: 30000
  });

  try {
    console.log('Connecting to QuickQ desk...');
    await client.connect();
    console.log('Connected successfully!');

    
    await exampleSetMasterLevel(client);
    await exampleControlChannels(client);
    await exampleControlPlayback(client);
    await exampleControlCueList(client);
    await exampleBlackout(client);

    console.log('\nAll examples completed successfully!');

    setTimeout(() => {
      client.disconnect();
      process.exit(0);
    }, 2000);

  } catch (error) {
    console.error('Error:', error);
    client.disconnect();
    process.exit(1);
  }
}

async function exampleSetMasterLevel(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Setting Master Level ---');
  
  const desk = await client.getDesk();
  
  const currentLevel = await desk.getMasterLevel();
  console.log(`Current master level: ${currentLevel}%`);
  
  await desk.setMasterLevel(75);
  console.log('Master level set to 75%');
  
  await new Promise(resolve => setTimeout(resolve, 1000));
}

async function exampleControlChannels(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Controlling Channels ---');
  
  const channel1 = await client.getChannel(1);
  const channel2 = await client.getChannel(2);
  const channel3 = await client.getChannel(3);
  
  const label1 = await channel1.getLabel();
  console.log(`Channel 1 label: ${label1}`);
  
  console.log('Setting channels 1-3 to 50%');
  await channel1.setValue(128);
  await channel2.setValue(128);
  await channel3.setValue(128);
  
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  console.log('Setting channel 1 to 100%');
  await channel1.setValue(255);
  
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  console.log('Setting channel 1 to 0%');
  await channel1.setValue(0);
  
  await new Promise(resolve => setTimeout(resolve, 1000));
}

async function exampleControlPlayback(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Controlling Playback ---');
  
  const playback1 = await client.getPlaybackFader(0);
  
  const currentLevel = await playback1.getLevel();
  console.log(`Current playback level: ${currentLevel}%`);
  
  console.log('Setting playback level to 80%');
  await playback1.setLevel(80);
  
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  console.log('Flashing playback fader');
  await playback1.flash();
  
  await new Promise(resolve => setTimeout(resolve, 500));
  
  console.log('Swoping playback');
  await playback1.swop();
  
  await new Promise(resolve => setTimeout(resolve, 1000));
}

async function exampleControlCueList(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Controlling Cue List ---');
  
  const cueList = await client.getCueStack(0);
  
  const currentCue = await cueList.getCurrentCue();
  console.log(`Current cue: ${currentCue}`);
  
  const playbackState = await cueList.getPlayState();
  console.log(`Playback state: ${playbackState}`);
  
  console.log('Going to cue 5');
  await cueList.go(5);
  
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  console.log('Going to next cue');
  await cueList.go();
  
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  console.log('Stopping playback');
  await cueList.stop();
  
  await new Promise(resolve => setTimeout(resolve, 1000));
}

async function exampleBlackout(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Blackout ---');
  
  const desk = await client.getDesk();
  
  console.log('Blacking out all channels');
  await desk.blackoutAll();
  
  console.log('Waiting 2 seconds...');
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  console.log('Restoring from blackout (by setting master to 100%)');
  await desk.setMasterLevel(100);
  
  await new Promise(resolve => setTimeout(resolve, 1000));
}

async function exampleAdvancedControl(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Advanced Control ---');
  
  
  const playback = await client.getPlaybackFader(0);
  await playback.setLevel(0);
  
  for (let i = 0; i <= 100; i += 10) {
    await playback.setLevel(i);
    console.log(`Playback level: ${i}%`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  
  console.log('Fading down to 0%');
  for (let i = 100; i >= 0; i -= 5) {
    await playback.setLevel(i);
    console.log(`Playback level: ${i}%`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

async function exampleChannelPreset(client: QuickQClient): Promise<void> {
  console.log('\n--- Example: Channel Preset ---');
  
  const channels = [1, 5, 10, 15, 20];
  
  console.log('Applying preset to channels:', channels);
  
  for (const channelId of channels) {
    const channel = await client.getChannel(channelId);
    await channel.setValue(200);
    console.log(`Channel ${channelId}: 78%`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  console.log('Clearing preset');
  for (const channelId of channels) {
    const channel = await client.getChannel(channelId);
    await channel.setValue(0);
    console.log(`Channel ${channelId}: 0%`);
  }
  
  await new Promise(resolve => setTimeout(resolve, 1000));
}

main();

process.on('SIGINT', () => {
  console.log('\n\nReceived SIGINT, shutting down...');
  process.exit(0);
});
