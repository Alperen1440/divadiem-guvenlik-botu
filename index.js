const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder
} = require('discord.js');
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState
} = require('@discordjs/voice');
const ytdl = require('@distube/ytdl-core');
const ytSearch = require('yt-search');
const ffmpegPath = require('ffmpeg-static');

// Bazı ortamlarda ffmpeg yolunu açıkça belirtmek için
process.env.FFMPEG_PATH = ffmpegPath;

const TOKEN = process.env.TOKEN;
const LOG_KANAL_ID = process.env.LOG_KANAL_ID;
const SES_KANAL_ID = process.env.SES_KANAL_ID;
const OTO_ROL_ID = process.env.OTO_ROL_ID;
const PREFIX = '!';

if (!TOKEN) {
  console.error('HATA: TOKEN ortam degiskeni bulunamadi.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const player = createAudioPlayer();
let activeConnection = null;
let currentSongTitle = null;

async function logGonder(guild, baslik, aciklama, renk = 0x2b2d31) {
  if (!LOG_KANAL_ID || !guild) return;
  const kanal = guild.channels.cache.get(LOG_KANAL_ID);
  if (!kanal || !kanal.isTextBased()) return;

  const embed = new EmbedBuilder()
    .setTitle(baslik)
    .setDescription(aciklama)
    .setColor(renk)
    .setTimestamp();

  await kanal.send({ embeds: [embed] }).catch(() => null);
}

async function anaSesKanalinaBaglan(guild) {
  if (!SES_KANAL_ID || !guild) return null;
  const kanal = guild.channels.cache.get(SES_KANAL_ID);
  if (!kanal || !kanal.isVoiceBased()) {
    console.warn('Uyari: SES_KANAL_ID gecersiz veya ses kanali degil.');
    return null;
  }

  const connection = joinVoiceChannel({
    channelId: kanal.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true
  });

  connection.subscribe(player);
  activeConnection = connection;

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000)
      ]);
    } catch {
      connection.destroy();
      setTimeout(() => anaSesKanalinaBaglan(guild), 5000);
    }
  });

  return connection;
}

async function sarkiCal(guild, aramaMetni, hedefKanal) {
  const conn = await anaSesKanalinaBaglan(guild);
  if (!conn) {
    return hedefKanal.send('Ses kanalina baglanilamadi. `SES_KANAL_ID` ayarini kontrol et.');
  }

  const aramaSonucu = await ytSearch(aramaMetni);
  const video = aramaSonucu?.videos?.[0];

  if (!video || !video.url) {
    return hedefKanal.send(`"${aramaMetni}" icin sarkı bulunamadi.`);
  }

  const stream = ytdl(video.url, {
    filter: 'audioonly',
    quality: 'highestaudio',
    highWaterMark: 1 << 25
  });

  const resource = createAudioResource(stream);
  currentSongTitle = video.title;
  player.play(resource);

  return hedefKanal.send(`Caliniyor: **${video.title}** (${video.timestamp})`);
}

player.on(AudioPlayerStatus.Idle, () => {
  currentSongTitle = null;
});

player.on('error', (err) => {
  console.error('Ses oynatici hatasi:', err.message);
  currentSongTitle = null;
});

function panelMesajiOlustur() {
  const embed = new EmbedBuilder()
    .setTitle('Sunucu Kontrol Paneli')
    .setDescription(
      [
        '**Moderasyon Komutlari:**',
        '`!at @uye [sebep]` • `!ban @uye [sebep]` • `!mute @uye [dakika] [sebep]`',
        '',
        '**Muzik Komutlari:**',
        '`!cal <sarki adi>` • `!dur`',
        '',
        `**Oto-Rol:** ${OTO_ROL_ID ? `<@&${OTO_ROL_ID}>` : 'Ayarlanmadi (`OTO_ROL_ID`)'}`,
        `**Aktif Sarkı:** ${currentSongTitle ? `**${currentSongTitle}**` : 'Yok'}`
      ].join('\n')
    )
    .setColor(0x5865f2);

  const satir1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_sarki_modal')
      .setLabel('Sarki Cal')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('panel_sarki_dur')
      .setLabel('Sarkiyi Durdur')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_ses_yenile')
      .setLabel('Ses Kanalina Don')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [satir1] };
}

client.once('ready', async () => {
  console.log(`Bot aktif: ${client.user.tag}`);

  for (const [, guild] of client.guilds.cache) {
    await anaSesKanalinaBaglan(guild);
    await logGonder(
      guild,
      'Bot Aktif',
      `**${client.user.tag}** bulut ortaminda baslatildi ve ses kanalina baglandi.`,
      0x57f287
    );
  }
});

client.on('guildMemberAdd', async (member) => {
  if (!OTO_ROL_ID) return;
  const rol = member.guild.roles.cache.get(OTO_ROL_ID);
  if (!rol) return;

  try {
    await member.roles.add(rol, 'Otomatik hos geldin rolu');
    await logGonder(
      member.guild,
      'Oto-Rol Verildi',
      `${member.user.tag} (${member.id}) kullanicisina <@&${rol.id}> rolu verildi.`,
      0x57f287
    );
  } catch (err) {
    await logGonder(
      member.guild,
      'Oto-Rol Hatasi',
      `${member.user.tag} kullanicisina rol verilemedi: \`${err.message}\``,
      0xed4245
    );
  }
});

client.on('interactionCreate', async (interaction) => {
  if (interaction.isButton()) {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ModerateMembers)) {
      return interaction.reply({ content: 'Bu paneli kullanma yetkin yok.', ephemeral: true });
    }

    if (interaction.customId === 'panel_sarki_modal') {
      const modal = new ModalBuilder()
        .setCustomId('modal_sarki_adi')
        .setTitle('Sarki Ismi Gir');

      const input = new TextInputBuilder()
        .setCustomId('sarki_adi_input')
        .setLabel('Calmak istedigin sarki adi')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(input));
      return interaction.showModal(modal);
    }

    if (interaction.customId === 'panel_sarki_dur') {
      player.stop();
      currentSongTitle = null;
      return interaction.reply({ content: 'Sarki durduruldu.', ephemeral: true });
    }

    if (interaction.customId === 'panel_ses_yenile') {
      await anaSesKanalinaBaglan(interaction.guild);
      return interaction.reply({ content: 'Ses kanalina baglanti yenilendi.', ephemeral: true });
    }
  }

  if (interaction.isModalSubmit() && interaction.customId === 'modal_sarki_adi') {
    const sarkiAdi = interaction.fields.getTextInputValue('sarki_adi_input').trim();
    await interaction.deferReply({ ephemeral: true });
    await sarkiCal(interaction.guild, sarkiAdi, interaction.channel);
    return interaction.editReply({ content: `"${sarkiAdi}" araniyor ve caliniyor.` });
  }
});

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const komut = (args.shift() || '').toLowerCase();

  if (komut === 'panel') {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
      return message.reply('Bu komutu kullanmak icin yetkin yok.');
    }
    return message.channel.send(panelMesajiOlustur());
  }

  if (komut === 'cal' || komut === 'play') {
    const sorgu = args.join(' ').trim();
    if (!sorgu) return message.reply('Kullanim: `!cal <sarki adi>`');
    return sarkiCal(message.guild, sorgu, message.channel);
  }

  if (komut === 'dur' || komut === 'stop') {
    player.stop();
    currentSongTitle = null;
    return message.reply('Sarki durduruldu.');
  }

  if (komut === 'at' || komut === 'kick') {
    if (!message.member.permissions.has(PermissionsBitField.Flags.KickMembers)) {
      return message.reply('Uyeleri atma yetkin yok.');
    }
    const hedef = message.mentions.members.first();
    if (!hedef) return message.reply('Kullanim: `!at @kullanici [sebep]`');
    if (!hedef.kickable) return message.reply('Bu kullaniciyi atamiyorum (rol veya yetki siniri).');

    const sebep = args.slice(1).join(' ') || 'Sebep belirtilmedi';
    await hedef.kick(`${sebep} (Islem: ${message.author.tag})`);
    await message.reply(`**${hedef.user.tag}** sunucudan atildi. Sebep: ${sebep}`);
    await logGonder(
      message.guild,
      'Uye Atildi (Kick)',
      `**Hedef:** ${hedef.user.tag} (${hedef.id})\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${sebep}`,
      0xfee75c
    );
    return;
  }

  if (komut === 'ban') {
    if (!message.member.permissions.has(PermissionsBitField.Flags.BanMembers)) {
      return message.reply('Uyeleri yasaklama yetkin yok.');
    }
    const hedef = message.mentions.members.first();
    if (!hedef) return message.reply('Kullanim: `!ban @kullanici [sebep]`');
    if (!hedef.bannable) return message.reply('Bu kullaniciyi yasaklayamiyorum (rol veya yetki siniri).');

    const sebep = args.slice(1).join(' ') || 'Sebep belirtilmedi';
    await hedef.ban({ reason: `${sebep} (Islem: ${message.author.tag})` });
    await message.reply(`**${hedef.user.tag}** sunucudan yasaklandi. Sebep: ${sebep}`);
    await logGonder(
      message.guild,
      'Uye Yasaklandi (Ban)',
      `**Hedef:** ${hedef.user.tag} (${hedef.id})\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${sebep}`,
      0xed4245
    );
    return;
  }

  if (komut === 'mute') {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
      return message.reply('Uyeleri susturma yetkin yok.');
    }
    const hedef = message.mentions.members.first();
    if (!hedef) return message.reply('Kullanim: `!mute @kullanici [dakika] [sebep]`');
    if (!hedef.moderatable) return message.reply('Bu kullaniciyi susturamiyorum (rol veya yetki siniri).');

    const dakika = parseInt(args[1], 10);
    const sureDakika = Number.isFinite(dakika) && dakika > 0 ? dakika : 10;
    const sebep =
      Number.isFinite(dakika) && dakika > 0
        ? args.slice(2).join(' ') || 'Sebep belirtilmedi'
        : args.slice(1).join(' ') || 'Sebep belirtilmedi';

    await hedef.timeout(sureDakika * 60 * 1000, `${sebep} (Islem: ${message.author.tag})`);
    await message.reply(`**${hedef.user.tag}** **${sureDakika} dakika** susturuldu. Sebep: ${sebep}`);
    await logGonder(
      message.guild,
      'Uye Susturuldu (Mute)',
      `**Hedef:** ${hedef.user.tag} (${hedef.id})\n**Sure:** ${sureDakika} dakika\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${sebep}`,
      0xfee75c
    );
  }
});

client.login(TOKEN);
