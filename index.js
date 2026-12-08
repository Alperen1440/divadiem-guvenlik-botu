const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder,
  SlashCommandBuilder,
  REST,
  Routes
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
const TICKET_KATEGORI_ID = process.env.TICKET_KATEGORI_ID;
const TICKET_YETKILI_ROL_ID = process.env.TICKET_YETKILI_ROL_ID;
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

const KATEGORI_HARITASI = {
  destek: { etiket: 'Destek', emoji: '🛠️' },
  sikayet: { etiket: 'Şikayet', emoji: '📢' },
  oneri: { etiket: 'Öneri', emoji: '💡' },
  diger: { etiket: 'Diğer', emoji: '📦' }
};

const SLASH_KOMUTLAR = [
  new SlashCommandBuilder()
    .setName('panel')
    .setDescription('Sunucu kontrol panelini gosterir'),
  new SlashCommandBuilder()
    .setName('ticketpanel')
    .setDescription('Butonlu ve formlu destek telsizi panelini gonderir'),
  new SlashCommandBuilder()
    .setName('sesyenile')
    .setDescription('Botun ses kanalina baglantisini yeniler'),
  new SlashCommandBuilder()
    .setName('at')
    .setDescription('Bir uyeyi sunucudan atar')
    .addUserOption((opt) =>
      opt.setName('uye').setDescription('Atilacak uye').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('sebep').setDescription('Islem sebebi').setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bir uyeyi sunucudan yasaklar')
    .addUserOption((opt) =>
      opt.setName('uye').setDescription('Yasaklanacak uye').setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName('sebep').setDescription('Islem sebebi').setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Bir uyeyi belirli sure susturur')
    .addUserOption((opt) =>
      opt.setName('uye').setDescription('Susturulacak uye').setRequired(true)
    )
    .addIntegerOption((opt) =>
      opt
        .setName('dakika')
        .setDescription('Susturma suresi (dakika, varsayilan 10)')
        .setMinValue(1)
        .setMaxValue(40320)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt.setName('sebep').setDescription('Islem sebebi').setRequired(false)
    )
].map((cmd) => cmd.toJSON());

async function slashKomutlariKaydet(botClient) {
  try {
    const rest = new REST({ version: '10' }).setToken(TOKEN);
    await rest.put(Routes.applicationCommands(botClient.user.id), {
      body: SLASH_KOMUTLAR
    });
    console.log('Slash komutlari basariyla kaydedildi.');
  } catch (err) {
    console.error('Slash komutlari kaydedilirken hata:', err.message);
  }
}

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

function destekTelsiziMesajiOlustur(guild) {
  const embed = new EmbedBuilder()
    .setTitle('🎫 | Destek telsizi')
    .setDescription(
      [
        'Bir konuda yardıma mı ihtiyacın var? Aşağıdan konuyu seç, kısa formu doldur; sana özel bir kanal açılır.',
        '',
        'Aynı anda bir açık talebin olabilir.'
      ].join('\n')
    )
    .setColor(0xd4a024)
    .setFooter({
      text: `📻 ${guild?.name || 'Divadiem'}`
    })
    .setTimestamp();

  const butonSatiri = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket_ac_destek')
      .setLabel('Destek')
      .setEmoji('🛠️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('ticket_ac_sikayet')
      .setLabel('Şikayet')
      .setEmoji('📢')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('ticket_ac_oneri')
      .setLabel('Öneri')
      .setEmoji('💡')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('ticket_ac_diger')
      .setLabel('Diğer')
      .setEmoji('📦')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [butonSatiri] };
}

function panelMesajiOlustur() {
  const embed = new EmbedBuilder()
    .setTitle('Sunucu Kontrol Paneli')
    .setDescription(
      [
        '**Moderasyon Komutlari:**',
        '`!at` / `/at` • `!ban` / `/ban` • `!mute` / `/mute`',
        '',
        '**Destek Telsizi:**',
        '`!ticketpanel` veya `/ticketpanel` ile butonlu ve formlu destek telsizi gonderilir.',
        '',
        '**Ses Baglantisi:**',
        '`7/24 Ses Kanalinda Kalma` • `!sesyenile` / `/sesyenile`',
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

function kullanicininAcikTicketKanaliniBul(guild, userId) {
  return guild.channels.cache.find(
    (ch) =>
      ch.type === ChannelType.GuildText &&
      ch.topic &&
      ch.topic.includes(`owner:${userId}`)
  );
}

async function uyeAtIslemi(guild, yetkiliMember, hedefMember, sebep) {
  if (!yetkiliMember.permissions.has(PermissionsBitField.Flags.KickMembers)) {
    return { ok: false, mesaj: 'Uyeleri atma yetkin yok.' };
  }
  if (!hedefMember) {
    return { ok: false, mesaj: 'Gecerli bir uye belirtilmedi.' };
  }
  if (!hedefMember.kickable) {
    return { ok: false, mesaj: 'Bu kullaniciyi atamiyorum (rol veya yetki siniri).' };
  }

  const sonSebep = sebep || 'Sebep belirtilmedi';
  await hedefMember.kick(`${sonSebep} (Islem: ${yetkiliMember.user.tag})`);
  await logGonder(
    guild,
    'Uye Atildi (Kick)',
    `**Hedef:** ${hedefMember.user.tag} (${hedefMember.id})\n**Yetkili:** ${yetkiliMember.user.tag}\n**Sebep:** ${sonSebep}`,
    0xfee75c
  );
  return { ok: true, mesaj: `**${hedefMember.user.tag}** sunucudan atildi. Sebep: ${sonSebep}` };
}

async function uyeBanIslemi(guild, yetkiliMember, hedefMember, sebep) {
  if (!yetkiliMember.permissions.has(PermissionsBitField.Flags.BanMembers)) {
    return { ok: false, mesaj: 'Uyeleri yasaklama yetkin yok.' };
  }
  if (!hedefMember) {
    return { ok: false, mesaj: 'Gecerli bir uye belirtilmedi.' };
  }
  if (!hedefMember.bannable) {
    return { ok: false, mesaj: 'Bu kullaniciyi yasaklayamiyorum (rol veya yetki siniri).' };
  }

  const sonSebep = sebep || 'Sebep belirtilmedi';
  await hedefMember.ban({ reason: `${sonSebep} (Islem: ${yetkiliMember.user.tag})` });
  await logGonder(
    guild,
    'Uye Yasaklandi (Ban)',
    `**Hedef:** ${hedefMember.user.tag} (${hedefMember.id})\n**Yetkili:** ${yetkiliMember.user.tag}\n**Sebep:** ${sonSebep}`,
    0xed4245
  );
  return { ok: true, mesaj: `**${hedefMember.user.tag}** sunucudan yasaklandi. Sebep: ${sonSebep}` };
}

async function uyeMuteIslemi(guild, yetkiliMember, hedefMember, sureDakika, sebep) {
  if (!yetkiliMember.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
    return { ok: false, mesaj: 'Uyeleri susturma yetkin yok.' };
  }
  if (!hedefMember) {
    return { ok: false, mesaj: 'Gecerli bir uye belirtilmedi.' };
  }
  if (!hedefMember.moderatable) {
    return { ok: false, mesaj: 'Bu kullaniciyi susturamiyorum (rol veya yetki siniri).' };
  }

  const sonSure = Number.isFinite(sureDakika) && sureDakika > 0 ? sureDakika : 10;
  const sonSebep = sebep || 'Sebep belirtilmedi';

  await hedefMember.timeout(sonSure * 60 * 1000, `${sonSebep} (Islem: ${yetkiliMember.user.tag})`);
  await logGonder(
    guild,
    'Uye Susturuldu (Mute)',
    `**Hedef:** ${hedefMember.user.tag} (${hedefMember.id})\n**Sure:** ${sonSure} dakika\n**Yetkili:** ${yetkiliMember.user.tag}\n**Sebep:** ${sonSebep}`,
    0xfee75c
  );
  return {
    ok: true,
    mesaj: `**${hedefMember.user.tag}** **${sonSure} dakika** susturuldu. Sebep: ${sonSebep}`
  };
}

async function yeniTicketKanaliAc(interaction, kategoriKey, konuBasligi, aciklamaMetni) {
  const guild = interaction.guild;
  const user = interaction.user;
  const kategoriBilgi = KATEGORI_HARITASI[kategoriKey] || { etiket: 'Destek', emoji: '🎫' };

  const mevcutKanal = kullanicininAcikTicketKanaliniBul(guild, user.id);
  if (mevcutKanal) {
    return interaction.editReply({
      content: `Zaten açık bir talebin bulunuyor: <#${mevcutKanal.id}>`
    });
  }

  const temizIsim =
    user.username
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '')
      .slice(0, 16) || 'uye';
  const kanalAdi = `${kategoriKey}-${temizIsim}`;

  const izinler = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionsBitField.Flags.ViewChannel]
    },
    {
      id: user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AttachFiles
      ]
    },
    {
      id: client.user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    }
  ];

  if (TICKET_YETKILI_ROL_ID && guild.roles.cache.has(TICKET_YETKILI_ROL_ID))
