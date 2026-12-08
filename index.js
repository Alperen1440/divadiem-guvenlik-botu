const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder
} = require('discord.js');
const {
  joinVoiceChannel,
  VoiceConnectionStatus,
  entersState
} = require('@discordjs/voice');

const TOKEN = process.env.TOKEN;
const LOG_KANAL_ID = process.env.LOG_KANAL_ID;
const SES_KANAL_ID = process.env.SES_KANAL_ID;
const OTO_ROL_ID = process.env.OTO_ROL_ID;
const PREFIX = '!';

if (!TOKEN) {
  console.error('HATA: TOKEN ortam degiskeni bulunamadi.');
  process.exit(1);
}

process.on('unhandledRejection', (reason) => {
  console.error('Yakalanmayan Promise hatasi:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Yakalanmayan istisna:', err);
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ]
});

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

  try {
    const connection = joinVoiceChannel({
      channelId: kanal.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true
    });

    connection.on('error', (err) => {
      console.error('Ses baglantisi hatasi:', err.message);
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5000)
        ]);
      } catch {
        try {
          connection.destroy();
        } catch {}
        setTimeout(() => anaSesKanalinaBaglan(guild), 5000);
      }
    });

    return connection;
  } catch (err) {
    console.error('Ses kanalina baglanirken hata:', err.message);
    return null;
  }
}

function panelMesajiOlustur() {
  const embed = new EmbedBuilder()
    .setTitle('Sunucu Kontrol Paneli')
    .setDescription(
      [
        '**Moderasyon Komutlari:**',
        '`!at @uye [sebep]` • `!ban @uye [sebep]` • `!mute @uye [dakika] [sebep]`',
        '',
        '**Ses Baglantisi:**',
        '`7/24 Ses Kanalinda Kalma` • `!sesyenile`',
        '',
        `**Oto-Rol:** ${OTO_ROL_ID ? `<@&${OTO_ROL_ID}>` : 'Ayarlanmadi (`OTO_ROL_ID`)'}`
      ].join('\n')
    )
    .setColor(0x5865f2);

  const satir1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_ses_yenile')
      .setLabel('Ses Kanalina Don')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('panel_durum')
      .setLabel('Ayar Durumu')
      .setStyle(ButtonStyle.Secondary)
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
  try {
    if (!interaction.isButton()) return;

    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ModerateMembers)) {
      return interaction.reply({ content: 'Bu paneli kullanma yetkin yok.', ephemeral: true });
    }

    if (interaction.customId === 'panel_ses_yenile') {
      await anaSesKanalinaBaglan(interaction.guild);
      return interaction.reply({ content: 'Ses kanalina baglanti yenilendi.', ephemeral: true });
    }

    if (interaction.customId === 'panel_durum') {
      return interaction.reply({
        content: [
          `Ses Kanal ID: \`${SES_KANAL_ID || 'Yok'}\``,
          `Log Kanal ID: \`${LOG_KANAL_ID || 'Yok'}\``,
          `Oto-Rol ID: \`${OTO_ROL_ID || 'Yok'}\``
        ].join('\n'),
        ephemeral: true
      });
    }
  } catch (err) {
    console.error('Etkilesim hatasi:', err.message);
  }
});

client.on('messageCreate', async (message) => {
  try {
    if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const komut = (args.shift() || '').toLowerCase();

    if (komut === 'panel') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
        return message.reply('Bu komutu kullanmak icin yetkin yok.');
      }
      return message.channel.send(panelMesajiOlustur());
    }

    if (komut === 'sesyenile') {
      await anaSesKanalinaBaglan(message.guild);
      return message.reply('Ses kanalina baglanti yenilendi.');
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
  } catch (err) {
    console.error('Komut islenirken hata:', err.message);
    message.reply(`Islem sirasinda hata olustu: \`${err.message}\``).catch(() => null);
  }
});

client.login(TOKEN);
