<script setup lang="ts">
import { ref, watch } from 'vue';
import { api, ApiError } from '@/api/client';
import { toast } from '@/stores/toast';

const props = defineProps<{ open: boolean; checkinId: string | null }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const REASONS = ['广告引流', '辱骂攻击', '色情低俗', '虚假打卡', '其他'];
const reason = ref('');
const detail = ref('');
const submitting = ref(false);
const error = ref('');

watch(
  () => props.open,
  (v) => {
    if (v) {
      reason.value = '';
      detail.value = '';
      error.value = '';
      submitting.value = false;
    }
  },
);

async function submit() {
  if (!props.checkinId) return;
  if (!reason.value) {
    error.value = '请选择举报原因';
    return;
  }
  submitting.value = true;
  error.value = '';
  try {
    await api.report(props.checkinId, { reason: reason.value, detail: detail.value });
    toast('举报已提交，我们会尽快处理', 'success');
    emit('close');
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '提交失败，请稍后重试';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="overlay">
      <div v-if="open" class="overlay sheet-overlay" @click.self="emit('close')">
        <section class="sheet-panel" role="dialog" aria-modal="true" aria-label="举报动态">
          <div class="sheet-handle" />
          <div class="sheet-head">
            <div>
              <h3>举报这条动态</h3>
              <div class="sub">请选择举报原因，提交后由管理员处理</div>
            </div>
            <button type="button" class="icon-btn" aria-label="关闭" @click="emit('close')">✕</button>
          </div>
          <div class="reasons">
            <button
              v-for="r in REASONS"
              :key="r"
              type="button"
              class="chip chip-brand"
              :class="{ active: reason === r }"
              @click="reason = r"
            >
              {{ r }}
            </button>
          </div>
          <div class="form-row" style="margin-top: 14px">
            <label class="form-label" for="report-detail">补充说明（选填）</label>
            <textarea id="report-detail" v-model="detail" class="field" rows="3" maxlength="200" placeholder="简单描述问题，最多 200 字" />
          </div>
          <div v-if="error" class="form-error">{{ error }}</div>
          <div class="row gap-10" style="margin-top: 16px">
            <button type="button" class="btn btn-ghost grow" :disabled="submitting" @click="emit('close')">取消</button>
            <button type="button" class="btn btn-primary grow" :disabled="submitting" @click="submit">
              {{ submitting ? '提交中…' : '提交举报' }}
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay-enter-active,
.overlay-leave-active {
  transition: opacity 0.18s ease;
}

.overlay-enter-from,
.overlay-leave-to {
  opacity: 0;
}

.reasons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
