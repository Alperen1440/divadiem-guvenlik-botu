require('dotenv').config();
const {
    Client,
    GatewayIntentBits,
    PermissionsBitField,
    EmbedBuilder
} = require('discord.js');
const {
    joinVoiceChannel,
    VoiceConnectionStatus,
    entersState
} = require('@discordjs/voice');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates
    ]
});

const userMessages = new Map();
let activeConnection = null;

function joinTargetVoiceChannel(guild) {
    const channelId = process.env.SES_KANAL_ID;
    if (!channelId || channelId === 'SES_KANAL_ID_BURAYA') return;

    const voiceChannel = guild.channels.cache.get(channelId);
    if (!voiceChannel || !voiceChannel.isVoiceBased()) {
        console.log('⚠️ Geçerli bir ses kanalı bulunamadı. .env içindeki SES_KANAL_ID değerini kontrol et.');
        return;
    }

    if (activeConnection) {
        try {
            activeConnection.destroy();
        } catch (_) {}
    }

    const connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: guild.id,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: true,
        selfMute: false
    });

    activeConnection = connection;
    console.log(`🔊 Ses kanalına bağlanıldı: ${voiceChannel.name}`);

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
            await Promise.race([
                entersState(connection, VoiceConnectionStatus.Signalling, 5000),
                entersState(connection, VoiceConnectionStatus.Connecting, 5000)
            ]);
        } catch (_) {
            try {
                connection.destroy();
            } catch (__) {}
            setTimeout(() => joinTargetVoiceChannel(guild), 3000);
        }
    });

    connection.on('error', (err) => {
        console.error('Ses bağlantısı hatası:', err);
    });
}

async function sendLog(guild, title, description, color = '#FF0000') {
    const logChannelId = process.env.LOG_KANAL_ID;
    if (!logChannelId || logChannelId === 'LOG_KANAL_ID_BURAYA') return;

    const logChannel = guild.channels.cache.get(logChannelId);
    if (!logChannel) return;

    const embed = new EmbedBuilder()
        .setTitle(`🛡️ ${title}`)
        .setDescription(description)
        .setColor(color)
        .setTimestamp();

    logChannel.send({ embeds: [embed] }).catch(() => {});
}

client.once('ready', () => {
    console.log(`✅ ${client.user.tag} aktif ve sunucuyu koruyor!`);
    client.guilds.cache.forEach((guild) => {
        joinTargetVoiceChannel(guild);
    });
});

// Bot ses kanalından düşürülürse veya çıkarılırsa otomatik geri gir
client.on('voiceStateUpdate', (oldState, newState) => {
    if (newState.id !== client.user.id) return;
    const targetChannelId = process.env.SES_KANAL_ID;
    if (!targetChannelId || targetChannelId === 'SES_KANAL_ID_BURAYA') return;

    if (oldState.channelId === targetChannelId && newState.channelId !== targetChannelId) {
        setTimeout(() => joinTargetVoiceChannel(newState.guild), 2000);
    }
});

// 1. YENİ HESAP (SAHTE HESAP) KORUMASI
client.on('guildMemberAdd', async (member) => {
    const minAccountAge = 7 * 24 * 60 * 60 * 1000; // 7 Gün
    const accountAge = Date.now() - member.user.createdTimestamp;

    if (accountAge < minAccountAge) {
        try {
            await member.send('⚠️ Güvenlik politikamız gereği 7 günden yeni hesaplar sunucuya kabul edilmemektedir.').catch(() => {});
            await member.kick('7 günden yeni şüpheli hesap.');

            sendLog(
                member.guild,
                'Şüpheli Hesap Atıldı',
                `**Kullanıcı:** ${member.user.tag} (${member.id})\n**Sebep:** Hesap 7 günden daha yeni.`
            );
        } catch (err) {
            console.error('Üye atılamadı:', err);
        }
    }
});

// 2. LİNK ENGEL & SPAM KORUMASI
client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.guild) return;

    // Yöneticileri muaf tut
    if (message.member.permissions.has(PermissionsBitField.Flags.Administrator)) return;

    // --- A) LİNK VE REKLAM ENGEL ---
    const linkRegex = /(https?:\/\/[^\s]+)|(discord\.gg\/[^\s]+)|(www\.[^\s]+)/gi;
    if (linkRegex.test(message.content)) {
        await message.delete().catch(() => {});
        const warning = await message.channel.send(`🚫 ${message.author}, bu sunucuda link paylaşmak yasaktır!`);
        setTimeout(() => warning.delete().catch(() => {}), 4000);

        sendLog(
            message.guild,
            'Link Engellendi',
            `**Kullanıcı:** ${message.author.tag}\n**Kanal:** ${message.channel}\n**İçerik:** \`${message.content}\``,
            '#FFA500'
        );
        return;
    }

    // --- B) SPAM (FLOOD) KORUMASI ---
    const now = Date.now();
    const userData = userMessages.get(message.author.id) || { count: 0, lastMessage: now };

    if (now - userData.lastMessage < 4000) {
        userData.count += 1;
    } else {
        userData.count = 1;
    }
    userData.lastMessage = now;
    userMessages.set(message.author.id, userData);

    if (userData.count >= 5) {
        try {
            await message.member.timeout(5 * 60 * 1000, 'Spam / Flood tespit edildi.');
            message.channel.send(`🔇 ${message.author} spam yaptığı için **5 dakika** susturuldu.`);
            userMessages.delete(message.author.id);

            sendLog(
                message.guild,
                'Spam Koruması Devrede',
                `**Kullanıcı:** ${message.author.tag}\n**İşlem:** 5 Dakika Susturma (Timeout)\n**Kanal:** ${message.channel}`
            );
        } catch (err) {
            console.error('Susturma hatası:', err);
        }
    }
});

client.login(process.env.TOKEN);
