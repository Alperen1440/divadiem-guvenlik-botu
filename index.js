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
        '`!at @uye [sebep]` • `!ban @uye [sebep]` • `!mute @uye [dakika] [sebep]`',
        '',
        '**Destek Telsizi:**',
        '`!ticketpanel` komutu ile butonlu ve formlu destek telsizi gonderilir.',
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

function kullanicininAcikTicketKanaliniBul(guild, userId) {
  return guild.channels.cache.find(
    (ch) =>
      ch.type === ChannelType.GuildText &&
      ch.topic &&
      ch.topic.includes(`owner:${userId}`)
  );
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

  if (TICKET_YETKILI_ROL_ID && guild.roles.cache.has(TICKET_YETKILI_ROL_ID)) {
    izinler.push({
      id: TICKET_YETKILI_ROL_ID,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    });
  }

  const parentId =
    TICKET_KATEGORI_ID &&
    guild.channels.cache.get(TICKET_KATEGORI_ID)?.type === ChannelType.GuildCategory
      ? TICKET_KATEGORI_ID
      : undefined;

  const kanal = await guild.channels.create({
    name: kanalAdi,
    type: ChannelType.GuildText,
    ...(parentId ? { parent: parentId } : {}),
    topic: `Talep sahibi: ${user.tag} | owner:${user.id} | kategori:${kategoriBilgi.etiket}`,
    permissionOverwrites: izinler
  });

  const ticketEmbed = new EmbedBuilder()
    .setTitle(`${kategoriBilgi.emoji} ${kategoriBilgi.etiket} Talebi Açıldı`)
    .setDescription(
      [
        `Merhaba <@${user.id}>, **${kategoriBilgi.etiket}** kategorisinde talebin oluşturuldu.`,
        'Yetkililer en kısa sürede seninle ilgilenecek.',
        '',
        `**Konu:** ${konuBasligi}`,
        `**Detay:** ${aciklamaMetni}`
      ].join('\n')
    )
    .setColor(0xd4a024)
    .setTimestamp();

  const kapatButonu = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket_kapat')
      .setLabel('Talebi Kapat')
      .setStyle(ButtonStyle.Danger)
  );

  await kanal.send({
    content: `<@${user.id}>${TICKET_YETKILI_ROL_ID ? ` • <@&${TICKET_YETKILI_ROL_ID}>` : ''}`,
    embeds: [ticketEmbed],
    components: [kapatButonu]
  });

  await logGonder(
    guild,
    'Yeni Talep Açıldı',
    `**Kategori:** ${kategoriBilgi.emoji} ${kategoriBilgi.etiket}\n**Kanal:** <#${kanal.id}>\n**Açan:** ${user.tag} (${user.id})\n**Konu:** ${konuBasligi}`,
    0x57f287
  );

  return interaction.editReply({
    content: `Özel kanalın açıldı: <#${kanal.id}>`
  });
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
    if (interaction.isButton()) {
      if (interaction.customId.startsWith('ticket_ac_')) {
        const kategoriKey = interaction.customId.replace('ticket_ac_', '');
        const kategoriBilgi = KATEGORI_HARITASI[kategoriKey];

        if (!kategoriBilgi) {
          return interaction.reply({ content: 'Geçersiz kategori seçimi.', ephemeral: true });
        }

        const mevcutKanal = kullanicininAcikTicketKanaliniBul(interaction.guild, interaction.user.id);
        if (mevcutKanal) {
          return interaction.reply({
            content: `Aynı anda yalnızca bir açık talebin olabilir: <#${mevcutKanal.id}>`,
            ephemeral: true
          });
        }

        const modal = new ModalBuilder()
          .setCustomId(`ticket_form_${kategoriKey}`)
          .setTitle(`${kategoriBilgi.emoji} ${kategoriBilgi.etiket} Formu`);

        const konuInput = new TextInputBuilder()
          .setCustomId('ticket_konu')
          .setLabel('Kısa Konu Başlığı')
          .setPlaceholder('Örn: Rol hatası, şikayet detayı, öneri...')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(100)
          .setRequired(true);

        const detayInput = new TextInputBuilder()
          .setCustomId('ticket_detay')
          .setLabel('Açıklama')
          .setPlaceholder('Sorununu veya talebini kısaca yaz...')
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(1000)
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder().addComponents(konuInput),
          new ActionRowBuilder().addComponents(detayInput)
        );

        return interaction.showModal(modal);
      }

      if (interaction.customId === 'ticket_kapat') {
        await interaction.reply({
          content: 'Bu talep kanalı 5 saniye içinde kapatılacak...'
        });

        const kanalAdi = interaction.channel?.name || 'bilinmeyen-kanal';
        const kapatan = interaction.user;

        await logGonder(
          interaction.guild,
          'Talep Kapatıldı',
          `**Kanal:** \`${kanalAdi}\`\n**Kapatan:** ${kapatan.tag} (${kapatan.id})`,
          0xed4245
        );

        setTimeout(async () => {
          await interaction.channel?.delete(`Talep kapatildi (${kapatan.tag})`).catch(() => null);
        }, 5000);
        return;
      }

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
            `Oto-Rol ID: \`${OTO_ROL_ID || 'Yok'}\``,
            `Ticket Kategori ID: \`${TICKET_KATEGORI_ID || 'Yok'}\``,
            `Ticket Yetkili Rol ID: \`${TICKET_YETKILI_ROL_ID || 'Yok'}\``
          ].join('\n'),
          ephemeral: true
        });
      }
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_form_')) {
      const kategoriKey = interaction.customId.replace('ticket_form_', '');
      const konuBasligi = interaction.fields.getTextInputValue('ticket_konu').trim();
      const aciklamaMetni = interaction.fields.getTextInputValue('ticket_detay').trim();

      await interaction.deferReply({ ephemeral: true });
      await yeniTicketKanaliAc(interaction, kategoriKey, konuBasligi, aciklamaMetni);
      return;
    }
  } catch (err) {
    console.error('Etkilesim hatasi:', err.message);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'İşlem sırasında bir hata oluştu.', ephemeral: true }).catch(() => null);
    }
  }
});

client.on('messageCreate', async (message) => {
  try {
    if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const komut = (args.shift() || '').toLowerCase();

    if (komut === 'ticketpanel') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
        return message.reply('Destek telsizini gondermek icin **Kanallari Yonet** yetkin olmali.');
      }
      return message.channel.send(destekTelsiziMesajiOlustur(message.guild));
    }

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
