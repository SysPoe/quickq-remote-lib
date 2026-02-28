#!/usr/bin/env node
import { program } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import { QuickQClient } from './client';

program
  .name('quickq-cli')
  .description('Comprehensive interactive CLI for controlling Chamsys QuickQ lighting desks')
  .option('-H, --host <ip>', 'QuickQ Desk IP address')
  .option('-p, --port <port>', 'QuickQ Desk Port', '9999')
  .option('-P, --password <password>', 'QuickQ Desk Password', '')
  .parse(process.argv);

const options = program.opts();

async function mainMenu(client: QuickQClient) {
  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Main Menu - Select an object to control:',
    choices: [
      { name: 'Desk (Global Controls)', value: 'desk' },
      { name: 'Channel', value: 'channel' },
      { name: 'Fixture', value: 'fixture' },
      { name: 'Group', value: 'group' },
      { name: 'Playback Fader', value: 'playback' },
      { name: 'Cue Stack', value: 'cuestack' },
      new inquirer.Separator(),
      { name: 'Disconnect and Exit', value: 'exit' }
    ]
  }]);

  try {
    switch (action) {
      case 'desk':
        await handleDesk(client);
        break;
      case 'channel':
        await handleChannel(client);
        break;
      case 'fixture':
        await handleFixture(client);
        break;
      case 'group':
        await handleGroup(client);
        break;
      case 'playback':
        await handlePlayback(client);
        break;
      case 'cuestack':
        await handleCueStack(client);
        break;
      case 'exit':
        console.log(chalk.yellow('Disconnecting...'));
        client.disconnect();
        process.exit(0);
    }
  } catch (error) {
    console.error(chalk.red('Error performing action:'), error);
  }

  // Loop back to main menu
  await mainMenu(client);
}

async function handleDesk(client: QuickQClient) {
  const desk = await client.getDesk();
  let masterLevel = 'Unknown';
  let grandMaster = 'Unknown';
  
  try { masterLevel = await desk.getMasterLevel() + '%'; } catch (e) {}
  try { grandMaster = await desk.getGrandMaster() + '%'; } catch (e) {}

  console.log(chalk.blue(`Desk Info | Master: ${masterLevel} | GrandMaster: ${grandMaster}`));

  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Desk Action:',
    choices: [
      { name: 'Set Master Level', value: 'master' },
      { name: 'Set GrandMaster Level', value: 'grandmaster' },
      { name: 'Blackout All', value: 'blackout' },
      { name: 'Clear All', value: 'clear' },
      { name: 'Reset', value: 'reset' },
      { name: 'Back to Main Menu', value: 'cancel' }
    ]
  }]);

  switch (action) {
    case 'master':
      const { level } = await inquirer.prompt([{
        type: 'number',
        name: 'level',
        message: 'Enter Master Level (0-100):',
        validate: (val) => val >= 0 && val <= 100 ? true : 'Between 0 and 100'
      }]);
      await desk.setMasterLevel(level);
      console.log(chalk.green(`Master level set to ${level}%`));
      break;
    case 'grandmaster':
      const { gmLevel } = await inquirer.prompt([{
        type: 'number',
        name: 'gmLevel',
        message: 'Enter GrandMaster Level (0-100):',
        validate: (val) => val >= 0 && val <= 100 ? true : 'Between 0 and 100'
      }]);
      await desk.setGrandMaster(gmLevel);
      console.log(chalk.green(`GrandMaster level set to ${gmLevel}%`));
      break;
    case 'blackout':
      await desk.blackoutAll();
      console.log(chalk.red('Blacked out all channels.'));
      break;
    case 'clear':
      await desk.clearAll();
      console.log(chalk.yellow('Cleared all desk programmer values.'));
      break;
    case 'reset':
      const { confirmReset } = await inquirer.prompt([{
        type: 'confirm',
        name: 'confirmReset',
        message: 'Are you sure you want to reset the desk state?',
        default: false
      }]);
      if (confirmReset) {
        await desk.reset();
        console.log(chalk.yellow('Desk reset initiated.'));
      }
      break;
  }
}

async function handleChannel(client: QuickQClient) {
  const { channelId } = await inquirer.prompt([{
    type: 'number',
    name: 'channelId',
    message: 'Enter Channel ID (1+):',
    validate: (val) => val >= 1 ? true : 'Valid ID required'
  }]);

  const channel = await client.getChannel(channelId);
  try {
    const label = await channel.getLabel();
    console.log(chalk.blue(`Selected Channel ${channelId} (Label: ${label || 'None'})`));
  } catch(e) {
    console.log(chalk.blue(`Selected Channel ${channelId}`));
  }

  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Channel Action:',
    choices: [
      { name: 'Set Value (0-255)', value: 'value' },
      { name: 'Back', value: 'cancel' }
    ]
  }]);

  if (action === 'value') {
    const { value } = await inquirer.prompt([{
      type: 'number',
      name: 'value',
      message: 'Enter value (0-255):',
      validate: (val) => val >= 0 && val <= 255 ? true : 'Between 0 and 255'
    }]);
    await channel.setValue(value);
    console.log(chalk.green(`Channel ${channelId} set to ${value}`));
  }
}

async function handleFixture(client: QuickQClient) {
  const { fixtureId } = await inquirer.prompt([{
    type: 'number',
    name: 'fixtureId',
    message: 'Enter Fixture ID (1+):',
    validate: (val) => val >= 1 ? true : 'Valid ID required'
  }]);

  const fixture = await client.getFixture(fixtureId);
  try {
    const address = await fixture.getAddress();
    const universe = await fixture.getUniverse();
    console.log(chalk.blue(`Selected Fixture ${fixtureId} [Universe ${universe}, Address ${address}]`));
  } catch(e) {
    console.log(chalk.blue(`Selected Fixture ${fixtureId}`));
  }

  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Fixture Action:',
    choices: [
      { name: 'Select', value: 'select' },
      { name: 'Deselect', value: 'deselect' },
      { name: 'Highlight', value: 'highlight' },
      { name: 'Set Attribute', value: 'setattr' },
      { name: 'Back', value: 'cancel' }
    ]
  }]);

  switch(action) {
    case 'select':
      await fixture.select();
      console.log(chalk.green(`Fixture ${fixtureId} selected`));
      break;
    case 'deselect':
      await fixture.deselect();
      console.log(chalk.green(`Fixture ${fixtureId} deselected`));
      break;
    case 'highlight':
      await fixture.highlight();
      console.log(chalk.green(`Fixture ${fixtureId} highlighted`));
      break;
    case 'setattr':
      const { attrId, attrVal } = await inquirer.prompt([
        { type: 'number', name: 'attrId', message: 'Attribute ID:' },
        { type: 'number', name: 'attrVal', message: 'Value (0-255):' }
      ]);
      await fixture.setAttribute(attrId, attrVal);
      console.log(chalk.green(`Fixture ${fixtureId} attribute ${attrId} set to ${attrVal}`));
      break;
  }
}

async function handleGroup(client: QuickQClient) {
  const { groupId } = await inquirer.prompt([{
    type: 'number',
    name: 'groupId',
    message: 'Enter Group ID (1+):',
    validate: (val) => val >= 1 ? true : 'Valid ID required'
  }]);

  const group = await client.getGroup(groupId);
  console.log(chalk.blue(`Selected Group ${groupId}`));

  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Group Action:',
    choices: [
      { name: 'Set Intensity Value (0-255)', value: 'value' },
      { name: 'Highlight Group', value: 'highlight' },
      { name: 'Back', value: 'cancel' }
    ]
  }]);

  switch (action) {
    case 'value':
      const { val } = await inquirer.prompt([{
        type: 'number', name: 'val', message: 'Value (0-255):'
      }]);
      await group.setValue(val);
      console.log(chalk.green(`Group ${groupId} set to ${val}`));
      break;
    case 'highlight':
      await group.highlight();
      console.log(chalk.green(`Group ${groupId} highlighted`));
      break;
  }
}

async function handlePlayback(client: QuickQClient) {
  const { playbackId } = await inquirer.prompt([{
    type: 'number',
    name: 'playbackId',
    message: 'Enter Playback Fader ID (0+):',
    validate: (val) => val >= 0 ? true : 'Valid ID required'
  }]);

  const playback = await client.getPlaybackFader(playbackId);
  try {
    const currentLevel = await playback.getLevel();
    console.log(chalk.blue(`Selected Playback ${playbackId} (Current Level: ${currentLevel}%)`));
  } catch (e) {
    console.log(chalk.blue(`Selected Playback ${playbackId}`));
  }

  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Playback Action:',
    choices: [
      { name: 'Set Level (0-100)', value: 'level' },
      { name: 'Flash', value: 'flash' },
      { name: 'Swop', value: 'swop' },
      { name: 'Back', value: 'cancel' }
    ]
  }]);

  switch (action) {
    case 'level':
      const { level } = await inquirer.prompt([{
        type: 'number',
        name: 'level',
        message: 'Enter level (0-100):',
        validate: (val) => val >= 0 && val <= 100 ? true : 'Between 0 and 100'
      }]);
      await playback.setLevel(level);
      console.log(chalk.green(`Playback ${playbackId} level set to ${level}%`));
      break;
    case 'flash':
      await playback.flash();
      console.log(chalk.green(`Flashed Playback ${playbackId}`));
      break;
    case 'swop':
      await playback.swop();
      console.log(chalk.green(`Swopped Playback ${playbackId}`));
      break;
  }
}

async function handleCueStack(client: QuickQClient) {
  const { cueStackId } = await inquirer.prompt([{
    type: 'number',
    name: 'cueStackId',
    message: 'Enter Cue Stack ID (0+):',
    validate: (val) => val >= 0 ? true : 'Valid ID required'
  }]);

  const cueStack = await client.getCueStack(cueStackId);
  
  try {
      const currentCue = await cueStack.getCurrentCue();
      const playState = await cueStack.getPlayState();
      console.log(chalk.blue(`Selected Cue Stack ${cueStackId} (Current Cue: ${currentCue}, State: ${playState})`));
  } catch (e) {
      console.log(chalk.blue(`Selected Cue Stack ${cueStackId}`));
  }

  const { action } = await inquirer.prompt([{
    type: 'list',
    name: 'action',
    message: 'Cue Stack Action:',
    choices: [
      { name: 'Go (Next Cue)', value: 'go_next' },
      { name: 'Go to specific Cue', value: 'go_specific' },
      { name: 'Stop', value: 'stop' },
      { name: 'Halt', value: 'halt' },
      { name: 'Back', value: 'cancel' }
    ]
  }]);

  switch (action) {
    case 'go_next':
      await cueStack.go();
      console.log(chalk.green(`Cue Stack ${cueStackId} progressing to next cue`));
      break;
    case 'go_specific':
      const { cueNumber } = await inquirer.prompt([{
        type: 'number',
        name: 'cueNumber',
        message: 'Enter Cue Number:'
      }]);
      await cueStack.go(cueNumber);
      console.log(chalk.green(`Cue Stack ${cueStackId} going to cue ${cueNumber}`));
      break;
    case 'stop':
      await cueStack.stop();
      console.log(chalk.yellow(`Cue Stack ${cueStackId} stopped`));
      break;
    case 'halt':
      await cueStack.halt();
      console.log(chalk.yellow(`Cue Stack ${cueStackId} halted`));
      break;
  }
}

async function start() {
  let host = options.host;
  
  if (!host) {
    const response = await inquirer.prompt([{
      type: 'input',
      name: 'host',
      message: 'Enter QuickQ Desk IP address (Host):',
      validate: (input) => input.trim().length > 0 ? true : 'Host IP is required'
    }]);
    host = response.host;
  }

  console.log(chalk.cyan(`\nConnecting to QuickQ desk at ${host}:${options.port}...`));
  
  const client = new QuickQClient({
    host: host,
    port: parseInt(options.port, 10),
    password: options.password,
    autoReconnect: true,
    reconnectInterval: 5000,
    timeout: 10000,
    heartbeatInterval: 30000
  });

  try {
    await client.connect();
    console.log(chalk.green('Connected successfully!\n'));
    
    process.on('SIGINT', () => {
      console.log(chalk.yellow('\nDisconnecting...'));
      client.disconnect();
      process.exit(0);
    });

    await mainMenu(client);
  } catch (error) {
    console.error(chalk.red('Failed to connect:'), error);
    client.disconnect();
    process.exit(1);
  }
}

start();
