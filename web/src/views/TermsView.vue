<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from '@/components/AppIcon.vue';

const props = defineProps<{ kind: 'terms' | 'privacy' }>();

interface Doc {
  title: string;
  updatedAt: string;
  intro: string;
  sections: { h: string; p: string[] }[];
}

const DOCS: Record<'terms' | 'privacy', Doc> = {
  terms: {
    title: '用户协议',
    updatedAt: '2026-12-25',
    intro: '欢迎使用「每日健身打卡」（以下简称「本产品」）。本产品与「培歌行」共用统一账号与登录体系。使用本产品前，请阅读并同意本协议。',
    sections: [
      {
        h: '一、服务说明',
        p: [
          '本产品为面向公众的健身习惯养成工具，提供每日打卡、连续天数统计、公开动态流与排行榜等功能。',
          '本产品中的消耗、时长等数据均为估算值，仅供自我记录与参考，不构成医疗、康复或专业运动建议。',
          '本产品可能根据运营需要调整、暂停或终止部分功能，重大变更会在页面内提示。',
        ],
      },
      {
        h: '二、账号与登录',
        p: [
          '本产品不单独注册账号，统一使用「培歌行」邮箱验证码登录；登录成功即视为你同意本协议与隐私政策。',
          '你应妥善保管自己的邮箱与登录会话，因个人原因导致的账号被他人使用，由你自行承担相应后果。',
          '昵称、头像、简介等账号资料由主站统一维护；账号注销请前往主站个人中心办理，注销后本产品内的健身资料与打卡记录将不再可用。',
        ],
      },
      {
        h: '三、用户内容规范',
        p: [
          '你在打卡备注、动态等位置发布的内容应遵守法律法规与公序良俗，不得包含广告引流、辱骂攻击、色情低俗、虚假打卡、违法违规等信息。',
          '公开到首页的备注会经过敏感词校验；命中敏感词时将无法公开，可修改备注或关闭「公开到首页」后保存为不公开记录。',
          '每条公开动态都提供举报入口；对违规内容，我们有权隐藏、删除或限制相关账号的公开展示。',
          '你可以随时在「我的」中关闭「公开上榜」或「公开我的打卡到首页」，关闭后相关内容不再出现在排行榜与动态流。',
        ],
      },
      {
        h: '四、使用规范',
        p: [
          '请勿通过篡改时间、重复提交、脚本刷量等方式伪造打卡或点赞数据；系统统一按北京时间与服务器时间判定「今天」，每天仅保留 1 条记录。',
          '补卡仅可补过去 7 天内漏打的日期，且需要消耗补卡券；补卡不计入连续天数、成就、排行榜与动态流。',
          '因不可抗力、网络故障或第三方服务异常导致的服务中断或数据延迟，我们会尽力恢复，但不承担由此产生的间接损失。',
        ],
      },
      {
        h: '五、协议变更',
        p: ['本协议更新后会在本页面公布并标注更新日期；继续使用本产品即视为接受更新后的协议。'],
      },
    ],
  },
  privacy: {
    title: '隐私政策',
    updatedAt: '2026-12-25',
    intro: '我们重视你的个人信息保护。本政策说明「每日健身打卡」在提供服务时收集、使用与保存信息的方式。',
    sections: [
      {
        h: '一、我们收集的信息',
        p: [
          '账号信息：来自「培歌行」统一账号的昵称、头像、头像颜色与用户标识（不包含密码，本产品不接触你的密码）。',
          '健身资料：你主动填写的身高、体重、目标体重、健身目标，以及体重体脂记录。',
          '打卡信息：打卡日期、训练类型（含「其他」时填写的自定义项目名）、时长、消耗、备注、照片、定位地点名称（选填）、是否公开，以及补卡与撤销记录。',
          '定位：仅当你主动点击打卡弹层里的「添加定位」时，浏览器才会获取当前位置（经纬度）并发送给高德地图，用于展示附近地点列表和搜索地点；你也可以直接输入地点名称。若浏览器无法提供定位（如部分 App 内置浏览器），会改为按访问 IP 向高德地图粗略估算到城市级并据此限定搜索范围。无论哪种方式，本产品只保存你选中的地点名称文本，不保存经纬度与 IP。',
          '互动信息：点赞记录、举报记录，以及你在「我的」中设置的提醒与公开开关。',
          '反馈信息：你主动提交的意见反馈内容、联系方式（选填）与提交页面，仅用于处理反馈与改进产品。',
        ],
      },
      {
        h: '二、信息如何使用',
        p: [
          '用于计算连续天数、累计统计、成就徽章、补卡券与排行榜名次，并在你主动公开时展示在首页「大家的打卡」。',
          '用于展示你的公开上榜名次与打卡动态：展示内容仅包括昵称、头像、名次与成绩、打卡类型与时长、消耗、备注、定位地点名称、动作与照片，不会展示邮箱。',
          '用于识别与处理违规内容（敏感词校验、举报处理）。',
        ],
      },
      {
        h: '三、信息如何保存与共享',
        p: [
          '账号数据保存在「培歌行」统一数据库中；本产品的健身资料与打卡数据保存在同一数据库的 fit_ 前缀表中，仅用于本产品提供服务。',
          '除法律法规要求或你主动公开的内容外，我们不会向第三方出售或共享你的个人信息；仅在把定位坐标转换为地点名称时调用高德地图逆地理编码服务（仅发送经纬度，不发送账号信息）。',
          '关闭「公开上榜」或「公开我的打卡到首页」后，对应内容不再对其他用户展示；删除体重记录或撤销当天打卡会同步删除对应数据。',
        ],
      },
      {
        h: '四、你的权利',
        p: [
          '你可以在「我的」和「统计」页查看、修改或删除健身资料、提醒设置、体重记录与公开开关。',
          '你可以通过举报入口反馈违规内容，也可以在主站申请账号注销；注销后本产品不再保留可关联到你账号的健身数据。',
        ],
      },
      {
        h: '五、健康免责声明',
        p: [
          '本产品提供的消耗、时长等数据均为估算值，仅用于习惯记录与自我参考，不构成医疗、康复或专业运动建议。',
          '开始任何训练或运动前，请评估自身健康状况；如存在基础疾病、伤病或孕期等情况，请先咨询医生或专业人员。训练过程中如有不适，请立即停止。',
          '因未遵循专业建议或超出自身承受能力训练造成的后果，由使用者自行承担。',
        ],
      },
    ],
  },
};

const doc = computed(() => DOCS[props.kind]);
</script>

<template>
  <div class="page legal-page">
    <div class="container legal-wrap">
      <RouterLink to="/me" class="back-link"><AppIcon name="back" :size="15" /> 返回</RouterLink>
      <header class="legal-head">
        <h1>{{ doc.title }}</h1>
        <span class="tiny muted">更新日期：{{ doc.updatedAt }} · 生效日期：{{ doc.updatedAt }}</span>
        <p>{{ doc.intro }}</p>
      </header>

      <article class="card legal-card">
        <section v-for="(s, i) in doc.sections" :key="i" :id="s.h.includes('健康') ? 'health' : undefined" class="legal-sec">
          <h2>{{ s.h }}</h2>
          <p v-for="(p, j) in s.p" :key="j">{{ p }}</p>
        </section>
      </article>

      <div class="row gap-10 wrap legal-foot">
        <RouterLink to="/terms" class="btn btn-outline btn-sm" :class="{ on: kind === 'terms' }">用户协议</RouterLink>
        <RouterLink to="/privacy" class="btn btn-outline btn-sm" :class="{ on: kind === 'privacy' }">隐私政策与健康免责声明</RouterLink>
        <RouterLink to="/" class="btn btn-ghost btn-sm">回到首页</RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.legal-wrap {
  max-width: 780px;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12.5px;
  color: var(--ink-3);
  margin-bottom: 10px;
}

.back-link:hover {
  color: var(--brand);
}

.legal-head h1 {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.3;
}

.legal-head p {
  margin-top: 10px;
  font-size: 14px;
  color: var(--ink-2);
  line-height: 1.75;
}

.legal-card {
  margin-top: 16px;
  padding: 22px 22px 8px;
}

.legal-sec {
  margin-bottom: 18px;
}

.legal-sec h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
  margin-bottom: 8px;
}

.legal-sec h2::before {
  content: '';
  width: 3px;
  height: 15px;
  border-radius: 2px;
  background: var(--brand);
  flex: none;
}

.legal-sec p {
  font-size: 14px;
  color: var(--ink-2);
  line-height: 1.9;
  margin: 6px 0;
}

.legal-foot {
  margin-top: 16px;
  justify-content: center;
}

.legal-foot .btn.on {
  border-color: var(--brand);
  color: var(--brand);
}

@media (max-width: 640px) {
  .legal-head h1 {
    font-size: 22px;
  }

  .legal-card {
    padding: 16px 14px 4px;
  }
}
</style>
